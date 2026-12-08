export const DYNAMIC_SLOT_ALIGNMENT = 0x10000;
export const DYNAMIC_SLOT_SIDECAR_SIZE = 0x10000;
export const DYNAMIC_PLAY_ARENA_START = 0x180000;
export const DYNAMIC_PLAY_ARENA_END = 0x7f0000;
export const DYNAMIC_OTADATA_ADDRESS = 0x7fe000;
export const DYNAMIC_MAX_SLOTS = 16;

// The default remains legacy for callers that have not inspected a device.
// Never infer a smaller Factory allocation from a firmware version string.
export const DYNAMIC_LEGACY_LAYOUT = Object.freeze({
  id: "dynamic-legacy", factorySize: 0x170000, arenaStart: 0x180000,
});
export const DYNAMIC_COMPACT_LAYOUT = Object.freeze({
  id: "dynamic-compact", factorySize: 0x0f0000, arenaStart: 0x100000,
});

export function requireDynamicLayout(layout = DYNAMIC_LEGACY_LAYOUT) {
  const known = [DYNAMIC_LEGACY_LAYOUT, DYNAMIC_COMPACT_LAYOUT].find((candidate) =>
    candidate.id === layout?.id && candidate.factorySize === layout.factorySize &&
    candidate.arenaStart === layout.arenaStart);
  if (!known) throw new Error("Unknown dynamic Launcher layout; inspect the device table first.");
  return known;
}

export const DYNAMIC_SYSTEM_PARTITIONS = Object.freeze([
  Object.freeze({ name: "nvs", type: 1, subtype: 2, offset: 0x9000, size: 0x6000 }),
  Object.freeze({ name: "phy_init", type: 1, subtype: 1, offset: 0xf000, size: 0x1000 }),
  Object.freeze({ name: "factory", type: 0, subtype: 0, offset: 0x10000, size: 0x170000 }),
]);

const LAUNCHER_PROVIDED_PARTITIONS = new Set([
  ...DYNAMIC_SYSTEM_PARTITIONS.map((entry) => entry.name),
  "otadata",
]);
// ESP-IDF internal data partitions do not represent play features, so their
// absence from the Launcher layout is not a compatibility limitation.
const LAUNCHER_IGNORED_DATA_SUBTYPES = new Set([0x03, 0x04, 0x05, 0x06]);

// Returns the partitions a merged play image declares that the Launcher
// layout never creates. App-only input carries no table, so it reports none.
export function unprovidedPartitionNames(entries) {
  if (!Array.isArray(entries)) return [];
  const names = [];
  for (const entry of entries) {
    if (!entry || typeof entry.name !== "string" || !entry.name) continue;
    if (LAUNCHER_PROVIDED_PARTITIONS.has(entry.name) || /^ota_\d+$/.test(entry.name)) continue;
    if (entry.type === 1 && LAUNCHER_IGNORED_DATA_SUBTYPES.has(entry.subtype)) continue;
    if (!names.includes(entry.name)) names.push(entry.name);
  }
  return names;
}

function requireInteger(value, name) {
  if (!Number.isSafeInteger(value)) throw new Error(`${name} must be a safe integer.`);
  return value;
}

export function alignDynamicSlotSize(value) {
  requireInteger(value, "Slot size");
  if (value <= 0) throw new Error("Slot size must be positive.");
  return Math.ceil(value / DYNAMIC_SLOT_ALIGNMENT) * DYNAMIC_SLOT_ALIGNMENT;
}

export function dynamicSlotAllocationSize(imageLength) {
  requireInteger(imageLength, "App image length");
  if (imageLength <= 0) throw new Error("App image length must be positive.");
  return alignDynamicSlotSize(imageLength) + DYNAMIC_SLOT_SIDECAR_SIZE;
}

function dynamicFreeRanges(slots, layout) {
  const physical = [...slots].sort((left, right) => left.offset - right.offset);
  const ranges = [];
  let cursor = layout.arenaStart;
  for (const slot of physical) {
    if (slot.offset > cursor) ranges.push({ offset: cursor, size: slot.offset - cursor });
    cursor = slot.offset + slot.size;
  }
  if (cursor < DYNAMIC_PLAY_ARENA_END) {
    ranges.push({ offset: cursor, size: DYNAMIC_PLAY_ARENA_END - cursor });
  }
  return ranges;
}

function dynamicLayoutState(slots, layout) {
  const freeRanges = dynamicFreeRanges(slots, layout);
  const remainingBytes = freeRanges.reduce((total, range) => total + range.size, 0);
  const largestFreeRange = freeRanges.reduce((largest, range) =>
    range.size > (largest?.size ?? 0) ? range : largest, null);
  const nextOffset = slots.reduce((end, slot) => Math.max(end, slot.offset + slot.size),
    layout.arenaStart);
  return {
    layout,
    arenaStart: layout.arenaStart,
    arenaEnd: DYNAMIC_PLAY_ARENA_END,
    arenaBytes: DYNAMIC_PLAY_ARENA_END - layout.arenaStart,
    nextOffset,
    remainingBytes,
    largestFreeRange: largestFreeRange ? { ...largestFreeRange } : null,
    freeRanges: freeRanges.map((range) => ({ ...range })),
    slotCount: slots.length,
  };
}

export function validateDynamicSlots(slots, layout = DYNAMIC_LEGACY_LAYOUT) {
  layout = requireDynamicLayout(layout);
  if (!Array.isArray(slots)) throw new Error("Dynamic slots must be an array.");
  if (slots.length > DYNAMIC_MAX_SLOTS) throw new Error("Dynamic layout exceeds 16 OTA slots.");

  for (let index = 0; index < slots.length; index++) {
    const slot = slots[index];
    if (!slot || slot.slotId !== index || slot.label !== `ota_${index}` ||
        slot.subtype !== 0x10 + index) {
      throw new Error(`Dynamic slot ${index + 1} identity is not contiguous.`);
    }
    if (!Number.isSafeInteger(slot.offset) || slot.offset % DYNAMIC_SLOT_ALIGNMENT !== 0 ||
        slot.offset < layout.arenaStart) {
      throw new Error(`Dynamic slot ${index + 1} offset is not play-arena aligned.`);
    }
    if (!Number.isSafeInteger(slot.imageLength) || slot.imageLength <= 0 ||
        slot.size !== dynamicSlotAllocationSize(slot.imageLength)) {
      throw new Error(`Dynamic slot ${index + 1} size does not match its app image.`);
    }
    if (slot.sidecarOffset !== slot.offset + slot.size - DYNAMIC_SLOT_SIDECAR_SIZE) {
      throw new Error(`Dynamic slot ${index + 1} sidecar is not at the partition tail.`);
    }
    if (slot.offset + slot.size > DYNAMIC_PLAY_ARENA_END) {
      throw new Error("Dynamic slots exceed the play arena.");
    }
  }
  const physical = [...slots].sort((left, right) => left.offset - right.offset);
  for (let index = 1; index < physical.length; index++) {
    if (physical[index].offset < physical[index - 1].offset + physical[index - 1].size) {
      throw new Error("Dynamic slot allocations overlap.");
    }
  }
  return dynamicLayoutState(slots, layout);
}

const MIB = 0x100000;

function formatMiB(bytes) {
  return `${(bytes / MIB).toFixed(2)} MiB`;
}

export class DynamicSpaceError extends Error {
  constructor({ requiredBytes, largestFreeBytes, freeBytes }) {
    const fragmented = freeBytes > largestFreeBytes
      ? `（共空闲 ${formatMiB(freeBytes)}，但不连续）`
      : "";
    super(`空间不足，该玩法需要 ${formatMiB(requiredBytes)} 连续空间，` +
      `设备当前最多可用 ${formatMiB(largestFreeBytes)}${fragmented}。`);
    this.name = "DynamicSpaceError";
    this.requiredBytes = requiredBytes;
    this.largestFreeBytes = largestFreeBytes;
    this.freeBytes = freeBytes;
  }
}

export function appendDynamicSlot(slots, imageLength, layout = DYNAMIC_LEGACY_LAYOUT) {
  const state = validateDynamicSlots(slots, layout);
  if (slots.length >= DYNAMIC_MAX_SLOTS) {
    throw new Error("The ESP-IDF OTA slot limit of 16 has been reached.");
  }

  const size = dynamicSlotAllocationSize(imageLength);
  const gap = state.freeRanges
    .filter((range) => range.size >= size)
    .sort((left, right) => left.size - right.size || left.offset - right.offset)[0];
  if (!gap) {
    throw new DynamicSpaceError({
      requiredBytes: size,
      largestFreeBytes: state.largestFreeRange?.size ?? 0,
      freeBytes: state.remainingBytes,
    });
  }

  const slotId = slots.length;
  const slot = {
    slotId,
    label: `ota_${slotId}`,
    type: 0,
    subtype: 0x10 + slotId,
    offset: gap.offset,
    size,
    imageLength,
    imageCapacity: size - DYNAMIC_SLOT_SIDECAR_SIZE,
    sidecarOffset: gap.offset + size - DYNAMIC_SLOT_SIDECAR_SIZE,
    sidecarSize: DYNAMIC_SLOT_SIDECAR_SIZE,
  };
  const nextSlots = [...slots, slot];
  const nextState = validateDynamicSlots(nextSlots, layout);
  return { slot, slots: nextSlots, ...nextState };
}

export function removeDynamicSlot(slots, slotId, layout = DYNAMIC_LEGACY_LAYOUT) {
  validateDynamicSlots(slots, layout);
  if (!Number.isInteger(slotId) || slotId < 0 || slotId >= slots.length) {
    throw new Error("Dynamic slot removal target is invalid.");
  }
  const removedSlot = slots[slotId];
  const nextSlots = slots
    .filter((slot) => slot.slotId !== slotId)
    .map((slot, nextSlotId) => ({
      ...slot,
      previousSlotId: slot.slotId,
      slotId: nextSlotId,
      label: `ota_${nextSlotId}`,
      subtype: 0x10 + nextSlotId,
    }));
  const state = validateDynamicSlots(nextSlots, layout);
  return {
    removedSlot,
    slots: nextSlots,
    moves: nextSlots.filter((slot) => slot.previousSlotId !== slot.slotId),
    ...state,
  };
}

export function planDynamicLibrary(imageLengths, layout = DYNAMIC_LEGACY_LAYOUT) {
  if (!Array.isArray(imageLengths)) throw new Error("App image lengths must be an array.");
  let slots = [];
  let result = validateDynamicSlots(slots, layout);
  for (const imageLength of imageLengths) {
    result = appendDynamicSlot(slots, imageLength, layout);
    slots = result.slots;
  }
  return { ...result, slots };
}

export function largestDynamicImage(slots, layout = DYNAMIC_LEGACY_LAYOUT) {
  const { largestFreeRange } = validateDynamicSlots(slots, layout);
  return (largestFreeRange?.size ?? 0) > DYNAMIC_SLOT_SIDECAR_SIZE
    ? largestFreeRange.size - DYNAMIC_SLOT_SIDECAR_SIZE
    : 0;
}

export function dynamicPartitionEntries(slots, layout = DYNAMIC_LEGACY_LAYOUT) {
  layout = requireDynamicLayout(layout);
  validateDynamicSlots(slots, layout);
  return [
    ...DYNAMIC_SYSTEM_PARTITIONS.map((entry) => ({
      ...entry, ...(entry.name === "factory" ? { size: layout.factorySize } : {}),
    })),
    ...slots.map(({ label: name, type, subtype, offset, size }) => ({
      name, type, subtype, offset, size,
    })),
    {
      name: "otadata",
      type: 1,
      subtype: 0,
      offset: DYNAMIC_OTADATA_ADDRESS,
      size: 0x2000,
    },
  ];
}

function samePartition(left, right) {
  return left?.name === right.name && left.type === right.type &&
    left.subtype === right.subtype && left.offset === right.offset &&
    left.size === right.size && (left.flags ?? 0) === 0;
}

export function parseDynamicPartitionEntries(entries) {
  if (!Array.isArray(entries)) throw new Error("Partition entries must be an array.");
  if (entries.length < DYNAMIC_SYSTEM_PARTITIONS.length + 1) {
    throw new Error("Dynamic partition table is incomplete.");
  }
  const factory = entries[2];
  const layout = [DYNAMIC_LEGACY_LAYOUT, DYNAMIC_COMPACT_LAYOUT].find((candidate) =>
    factory?.size === candidate.factorySize);
  if (!layout) throw new Error("Dynamic Factory size is not a reviewed Launcher layout.");
  for (let index = 0; index < DYNAMIC_SYSTEM_PARTITIONS.length; index++) {
    const expected = { ...DYNAMIC_SYSTEM_PARTITIONS[index] };
    if (expected.name === "factory") expected.size = layout.factorySize;
    if (!samePartition(entries[index], expected)) {
      throw new Error(`Dynamic system partition ${index + 1} does not match the v0.3 contract.`);
    }
  }
  const otadata = entries.at(-1);
  if (!samePartition(otadata, {
    name: "otadata", type: 1, subtype: 0,
    offset: DYNAMIC_OTADATA_ADDRESS, size: 0x2000,
  })) throw new Error("Dynamic otadata partition does not match the v0.3 contract.");

  const appEntries = entries.slice(DYNAMIC_SYSTEM_PARTITIONS.length, -1);
  if (appEntries.length > DYNAMIC_MAX_SLOTS) throw new Error("Dynamic layout exceeds 16 OTA slots.");
  const slots = appEntries.map((entry, slotId) => {
    if (entry.name !== `ota_${slotId}` || entry.type !== 0 ||
        entry.subtype !== 0x10 + slotId || (entry.flags ?? 0) !== 0) {
      throw new Error(`Dynamic partition position ${slotId + 1} is not contiguous.`);
    }
    if (!Number.isSafeInteger(entry.offset) || !Number.isSafeInteger(entry.size) ||
        entry.offset < layout.arenaStart ||
        entry.offset % DYNAMIC_SLOT_ALIGNMENT !== 0 ||
        entry.size < DYNAMIC_SLOT_ALIGNMENT * 2 ||
        entry.size % DYNAMIC_SLOT_ALIGNMENT !== 0) {
      throw new Error(`Dynamic partition ${entry.name} has an invalid boundary.`);
    }
    if (entry.offset + entry.size > DYNAMIC_PLAY_ARENA_END) {
      throw new Error("Dynamic partitions exceed the play arena.");
    }
    return {
      slotId,
      label: entry.name,
      type: entry.type,
      subtype: entry.subtype,
      offset: entry.offset,
      size: entry.size,
      imageCapacity: entry.size - DYNAMIC_SLOT_SIDECAR_SIZE,
      sidecarOffset: entry.offset + entry.size - DYNAMIC_SLOT_SIDECAR_SIZE,
      sidecarSize: DYNAMIC_SLOT_SIDECAR_SIZE,
    };
  });
  const physical = [...slots].sort((left, right) => left.offset - right.offset);
  for (let index = 1; index < physical.length; index++) {
    if (physical[index].offset < physical[index - 1].offset + physical[index - 1].size) {
      throw new Error("Dynamic partition allocations overlap.");
    }
  }
  const state = dynamicLayoutState(slots, layout);
  return {
    slots,
    ...state,
  };
}

export function createDynamicAppendSession(slots, imageLength, layout = DYNAMIC_LEGACY_LAYOUT) {
  const plan = appendDynamicSlot(slots, imageLength, layout);
  return {
    phase: "planned",
    committed: false,
    recoveryRequired: false,
    verificationRequired: false,
    oldLibraryIntact: true,
    plan,
    error: null,
  };
}

export function reduceDynamicAppend(session, event) {
  if (!session || !event || ["completed", "failed", "verification-required", "recovery-required"].includes(session?.phase)) {
    return session;
  }
  const transitions = {
    planned: ["begin", "writing-app"],
    "writing-app": ["app-written", "verifying-app"],
    "verifying-app": ["app-verified", "writing-sidecar"],
    "writing-sidecar": ["sidecar-written", "verifying-sidecar"],
    "verifying-sidecar": ["sidecar-verified", "writing-table"],
    "writing-table": ["table-written", "verifying-table"],
    "verifying-table": ["table-verified", "clearing-otadata"],
    "clearing-otadata": ["otadata-cleared", "completed"],
  };
  const transition = transitions[session.phase];
  if (transition && event.type === transition[0]) {
    const phase = transition[1];
    const committed = session.committed || event.type === "table-written";
    return {
      ...session,
      phase,
      committed,
      oldLibraryIntact: !committed,
    };
  }
  if (event.type === "failure") {
    const tableWriteInterrupted = session.phase === "writing-table";
    const tableWrittenButUnconfirmed = ["verifying-table", "clearing-otadata"].includes(session.phase);
    return {
      ...session,
      phase: tableWriteInterrupted ? "recovery-required"
        : tableWrittenButUnconfirmed ? "verification-required" : "failed",
      recoveryRequired: tableWriteInterrupted,
      verificationRequired: tableWrittenButUnconfirmed,
      oldLibraryIntact: !tableWriteInterrupted && !tableWrittenButUnconfirmed,
      error: event.error ?? "Dynamic append failed.",
    };
  }
  return session;
}

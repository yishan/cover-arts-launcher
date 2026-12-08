<p align="right">
  <a href="CHANGELOG.zh_CN.md">简体中文</a> · <strong>English</strong>
</p>

# Changelog

## Unreleased

## v1.7.0 — 2026-12-08

- Restore the running play after automatic sleep; a restart or power cycle still
  returns to the Launcher. Prevent clipping in the Launcher top bar.
- Browse the official Play Manager catalog by title or category and defer
  firmware downloads until needed for installation.
- Adapt official titles to supported glyphs and default local titles to the
  filename. Clarify official URL, missing-partition, and capacity warnings.
- Keep full App readback verification at 115200 baud by default, with optional
  230400-baud readback in high-speed mode.
- Synchronize the creator compatibility skill with its AI Passport distribution.

## v1.6.0 — 2026-10-08

- Reduced Factory reservation by 512 KiB; compact-layout play storage is
  6.9375 MiB. Complete initialization clears the old play library.
- Compressed Chinese glyphs losslessly, enabled size optimization, and disabled
  unused LVGL widgets without reducing title coverage.
- Added explicit compact/legacy dynamic-layout recognition and allocation bounds
  checks in the firmware and browser installer.
- Accelerated complete App readback at 230400 baud with protected transport
  handling; restores 115200 baud before writes and retains full verification.
- Preserved consecutive installation, arbitrary deletion, logical reordering,
  hole reuse, and generic-play return behavior.
- Added destination-guarded release preflight and a publication SOP for
  `yishan/cover-arts-launcher`.

## v1.5.0 — 2026-10-01

- Added arbitrary play deletion with transactional logical reordering; retained
  application bytes stay at their physical Flash offsets.
- Added smallest-fitting-hole reuse for later installs and clear rejection when
  free space is too fragmented for one contiguous allocation.
- Preserved launch counts across logical position changes by migrating records
  using the play's stable Source ID or firmware identity.
- Added consecutive installation in one browser permission session, with an
  automatic download-session refresh between plays and one final device restart.
- Improved Web Serial reliability with serialized transport access, a stable
  transfer rate, readback verification, and recovery guidance that distinguishes
  pre-commit failures from an already-committed directory.
- Kept the v1.3.1 dynamic-storage format and generic-play compatibility; automatic
  physical compaction remains out of scope.

## v1.3.1 — 2026-09-29

- Replaced the fixed three-position layout with dynamic play storage allocated
  from each verified firmware image's actual size.
- Changed the Cover Art library to show only installed plays and added a compact
  details view with version, install history, and launch count.
- Improved Chinese labels and play-title support, cover layout, bottom hints,
  metadata recognition, and launch-time verification.
- Preserved generic-play compatibility: restart or power cycle returns to the
  Launcher, while adapted cover pages may optionally support `Up Long`.
- Added a migration warning: the first complete v1.3.1 installation replaces the
  old Flash layout, clears older installed plays, and requires adding them again.
- Kept this first dynamic-storage release append-only; arbitrary middle deletion
  and automatic physical compaction remain future work.

## v1.0.0 — 2026-09-24

- Released the factory Cover Art launcher with three fixed 2 MiB play positions
  for the ESP32-C3 8 MiB AI Passport.
- Added cover-first on-device navigation, empty-position support, Chinese play
  titles, adjacent-card previews, and verified one-shot play launching.
- Added restart and power-cycle return compatibility for generic plays, plus an
  optional `Up Long` return protocol scoped to a play's existing cover page.
- Added the browser Play Manager for complete-system migration, official Play URL
  import, local firmware import, cover preview and conversion, title/glyph
  checks, verified writes, replacement, erasure, reset, and recovery.
- Added app/cover SHA binding, double-bank metadata and trust receipts, scoped
  cleanup after failure, and inventory validation after reconnect.
- Added public installation, user, creator-skill, provenance, build, and release
  documentation under the MIT License.

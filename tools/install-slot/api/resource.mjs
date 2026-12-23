import {
  officialResourceUrl,
  fetchOfficial,
  OFFICIAL_PROXY_CORS_ORIGIN,
  proxyErrorMessage,
} from "../lib/official-proxy-core.js";

export default async function handler(request, response) {
  if (request.method !== "GET") {
    response.setHeader("allow", "GET");
    return response.status(405).json({ error: "Method not allowed." });
  }

  try {
    const value = Array.isArray(request.query.url) ? request.query.url[0] : request.query.url;
    const target = officialResourceUrl(value ?? "");
    const upstream = await fetchOfficial(target);

    response.setHeader("cache-control", "no-store");
    response.setHeader("access-control-allow-origin", OFFICIAL_PROXY_CORS_ORIGIN);
    response.status(upstream.status);
    response.setHeader("content-type", upstream.headers.get("content-type") ?? "application/octet-stream");
    return response.send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    response.setHeader("cache-control", "no-store");
    response.setHeader("access-control-allow-origin", OFFICIAL_PROXY_CORS_ORIGIN);
    return response.status(400).json({ error: proxyErrorMessage(error) });
  }
}

// CloudFront Function (viewer-response) — attach to every behavior.
// Adds CORS to every response, including redirects and error responses, so
// M2 manifest.cors and N2 network.cors pass from any calling origin.
function handler(event) {
  const response = event.response;
  const headers = response.headers;
  headers["access-control-allow-origin"] = { value: "*" };
  headers["access-control-allow-methods"] = { value: "GET, HEAD, OPTIONS, POST" };
  headers["access-control-allow-headers"] = { value: "Content-Type" };
  headers["access-control-expose-headers"] = { value: "Content-Type" };
  headers["strict-transport-security"] = { value: "max-age=31536000; includeSubDomains" };
  return response;
}

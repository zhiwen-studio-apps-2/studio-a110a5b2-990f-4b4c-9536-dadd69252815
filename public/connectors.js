// @openfin/here-connectors 1.0.0-alpha. Provided by HERE; do not edit.
"use strict";
(() => {
  // src/errors.ts
  var CONNECTORS_UNAVAILABLE = "ERROR_APPSTUDIO_CONNECTORS_UNAVAILABLE";
  var INVALID_REQUEST = "ERROR_APPSTUDIO_CONNECTORS_INVALID_REQUEST";
  var CONNECTOR_PROXY_ERROR = "ERROR_APPSTUDIO_CONNECTOR_PROXY";

  // src/protocol.ts
  var PROTOCOL_VERSION = 1;
  var HELLO = "here:connectors:hello";
  var WELCOME = "here:connectors:welcome";
  var ERROR_CODE_PATTERN = /^ERROR_APPSTUDIO_[A-Z_]+$/;
  var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  var isWelcomeFor = (value, nonce) => isRecord(value) && value.type === WELCOME && value.version === PROTOCOL_VERSION && value.nonce === nonce;
  var isErrorCode = (value) => typeof value === "string" && ERROR_CODE_PATTERN.test(value);

  // src/connect.ts
  var DEFAULT_TIMEOUT_MS = 5e3;
  var connectorError = (code) => Object.assign(new Error(code), { code });
  var charsetOf = (contentType) => /;\s*charset="?([^";\s]+)"?/i.exec(contentType)?.[1] ?? "utf8";
  var decodeText = (bytes, charset) => {
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch {
      return new TextDecoder().decode(bytes);
    }
  };
  var toConnectorResponse = (result) => {
    const bytes = new Uint8Array(result.body);
    return Object.freeze({
      status: result.status,
      ok: result.status >= 200 && result.status < 300,
      contentType: result.contentType,
      filename: result.filename,
      headers: Object.freeze({ ...result.headers }),
      text: async () => decodeText(bytes, charsetOf(result.contentType)),
      json: async () => JSON.parse(new TextDecoder().decode(bytes)),
      blob: async () => new Blob([bytes], { type: result.contentType })
    });
  };
  var hasHeader = (headers, name) => Object.keys(headers ?? {}).some((key) => key.toLowerCase() === name);
  var encodeBody = async (init) => {
    const { body, headers } = init;
    if (body === void 0) {
      return { headers };
    }
    if (typeof body === "string") {
      return { body: new TextEncoder().encode(body).buffer, headers };
    }
    if (body instanceof Blob) {
      const withType = body.type && !hasHeader(headers, "content-type") ? { ...headers, "content-type": body.type } : headers;
      return { body: await body.arrayBuffer(), headers: withType };
    }
    throw connectorError(INVALID_REQUEST);
  };
  var createNonce = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  var openPort = async (timeoutMs) => new Promise((resolve, reject) => {
    const nonce = createNonce();
    const handleMessage = (event) => {
      const port = event.ports[0];
      if (event.source !== globalThis.window || event.origin !== globalThis.location.origin || !isWelcomeFor(event.data, nonce) || !port) {
        return;
      }
      cleanup();
      resolve(port);
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(connectorError(CONNECTORS_UNAVAILABLE));
    }, timeoutMs);
    const cleanup = () => {
      clearTimeout(timer);
      globalThis.removeEventListener("message", handleMessage);
    };
    globalThis.addEventListener("message", handleMessage);
    const hello = { type: HELLO, version: PROTOCOL_VERSION, nonce };
    globalThis.postMessage(hello, globalThis.location.origin);
  });
  var createConnectors = (port) => {
    let lastId = 0;
    const pending = /* @__PURE__ */ new Map();
    port.addEventListener("message", (event) => {
      const response = event.data;
      if (!isRecord(response) || typeof response.id !== "number") {
        return;
      }
      const entry = pending.get(response.id);
      if (!entry) {
        return;
      }
      pending.delete(response.id);
      if (response.ok === true) {
        entry.resolve(response.result);
      } else {
        entry.reject(connectorError(isErrorCode(response.code) ? response.code : CONNECTOR_PROXY_ERROR));
      }
    });
    port.start();
    const call = async (operation, payload, transfer = []) => new Promise((resolve, reject) => {
      lastId += 1;
      const id = lastId;
      const request = { id, operation, payload };
      pending.set(id, { resolve, reject });
      try {
        port.postMessage(request, transfer);
      } catch {
        pending.delete(id);
        reject(connectorError(INVALID_REQUEST));
      }
    });
    return Object.freeze({
      list: async () => call("list"),
      fetch: async (connectorId, path, init = {}) => {
        const { body, headers } = await encodeBody(init);
        const payload = { connectorId, path, method: init.method, query: init.query, headers, body };
        return toConnectorResponse(await call("fetch", payload, body ? [body] : []));
      },
      callTool: async (connectorId, toolName, args = {}) => call("callTool", { connectorId, toolName, arguments: args })
    });
  };
  var connection;
  var connect = async ({ timeoutMs = DEFAULT_TIMEOUT_MS } = {}) => {
    connection ??= openPort(timeoutMs).then((port) => createConnectors(port));
    try {
      return await connection;
    } catch (error) {
      connection = void 0;
      throw error;
    }
  };

  // src/connectors-script.ts
  globalThis.here = Object.freeze({ connect });
})();

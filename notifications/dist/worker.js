var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ../../post96/notifications/node_modules/uint8array-extras/index.js
var objectToString = Object.prototype.toString;
var uint8ArrayStringified = "[object Uint8Array]";
var arrayBufferStringified = "[object ArrayBuffer]";
function isType(value, typeConstructor, typeStringified) {
  if (!value) {
    return false;
  }
  if (value.constructor === typeConstructor) {
    return true;
  }
  return objectToString.call(value) === typeStringified;
}
__name(isType, "isType");
function isUint8Array(value) {
  return isType(value, Uint8Array, uint8ArrayStringified);
}
__name(isUint8Array, "isUint8Array");
function isArrayBuffer(value) {
  return isType(value, ArrayBuffer, arrayBufferStringified);
}
__name(isArrayBuffer, "isArrayBuffer");
function isUint8ArrayOrArrayBuffer(value) {
  return isUint8Array(value) || isArrayBuffer(value);
}
__name(isUint8ArrayOrArrayBuffer, "isUint8ArrayOrArrayBuffer");
function toUint8ArrayIfArrayBuffer(value) {
  return isArrayBuffer(value) ? new Uint8Array(value) : value;
}
__name(toUint8ArrayIfArrayBuffer, "toUint8ArrayIfArrayBuffer");
function assertUint8ArrayOrArrayBuffer(value) {
  if (!isUint8ArrayOrArrayBuffer(value)) {
    throw new TypeError(`Expected \`Uint8Array\` or \`ArrayBuffer\`, got \`${typeof value}\``);
  }
}
__name(assertUint8ArrayOrArrayBuffer, "assertUint8ArrayOrArrayBuffer");
function toUint8Array(value) {
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new TypeError(`Unsupported value, got \`${typeof value}\`.`);
}
__name(toUint8Array, "toUint8Array");
function concatUint8Arrays(arrays, totalLength) {
  if (arrays.length === 0) {
    return new Uint8Array(0);
  }
  totalLength ??= arrays.reduce((accumulator, currentValue) => accumulator + currentValue.byteLength, 0);
  const returnValue = new Uint8Array(totalLength);
  let offset = 0;
  for (let array of arrays) {
    assertUint8ArrayOrArrayBuffer(array);
    array = toUint8ArrayIfArrayBuffer(array);
    returnValue.set(array, offset);
    offset += array.length;
  }
  return returnValue;
}
__name(concatUint8Arrays, "concatUint8Arrays");
var cachedDecoders = {
  utf8: new globalThis.TextDecoder("utf8")
};
function assertString(value) {
  if (typeof value !== "string") {
    throw new TypeError(`Expected \`string\`, got \`${typeof value}\``);
  }
}
__name(assertString, "assertString");
var cachedEncoder = new globalThis.TextEncoder();
function stringToUint8Array(string) {
  assertString(string);
  return cachedEncoder.encode(string);
}
__name(stringToUint8Array, "stringToUint8Array");
function base64ToBase64Url(base64) {
  return base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
__name(base64ToBase64Url, "base64ToBase64Url");
function base64UrlToBase64(base64url2) {
  const base64 = base64url2.replaceAll("-", "+").replaceAll("_", "/");
  const padding = (4 - base64.length % 4) % 4;
  return base64 + "=".repeat(padding);
}
__name(base64UrlToBase64, "base64UrlToBase64");
var MAX_BLOCK_SIZE = 65535;
function uint8ArrayToBase64(array, { urlSafe = false } = {}) {
  assertUint8ArrayOrArrayBuffer(array);
  array = toUint8ArrayIfArrayBuffer(array);
  let base64 = "";
  for (let index = 0; index < array.length; index += MAX_BLOCK_SIZE) {
    const chunk = array.subarray(index, index + MAX_BLOCK_SIZE);
    base64 += globalThis.btoa(String.fromCodePoint.apply(void 0, chunk));
  }
  return urlSafe ? base64ToBase64Url(base64) : base64;
}
__name(uint8ArrayToBase64, "uint8ArrayToBase64");
function base64ToUint8Array(base64String) {
  assertString(base64String);
  return Uint8Array.from(globalThis.atob(base64UrlToBase64(base64String)), (x) => x.codePointAt(0));
}
__name(base64ToUint8Array, "base64ToUint8Array");
var byteToHexLookupTable = Array.from({ length: 256 }, (_, index) => index.toString(16).padStart(2, "0"));

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/utils.js
function encodeRecordSize(size) {
  const bytes2 = new Uint8Array(4);
  new DataView(bytes2.buffer).setUint32(0, size);
  return bytes2;
}
__name(encodeRecordSize, "encodeRecordSize");
function invariant(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
__name(invariant, "invariant");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/client-keys.js
async function deriveClientKeys(sub) {
  const bytes2 = base64ToUint8Array(sub.keys.p256dh);
  const authSecretBytes = base64ToUint8Array(sub.keys.auth);
  invariant(bytes2.byteLength === 65 && bytes2[0] === 4, "Subscription p256dh is not an uncompressed P-256 point");
  invariant(authSecretBytes.byteLength === 16, "Subscription auth secret is not 16 bytes");
  return {
    publicKeyBytes: bytes2,
    publicKey: await crypto.subtle.importKey("raw", bytes2, {
      name: "ECDH",
      namedCurve: "P-256"
    }, false, []),
    authSecretBytes
  };
}
__name(deriveClientKeys, "deriveClientKeys");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/hkdf.js
function createHMAC(data) {
  const keyPromise = crypto.subtle.importKey("raw", data, {
    name: "HMAC",
    hash: "SHA-256"
  }, false, ["sign"]);
  return {
    hash: /* @__PURE__ */ __name(async (input) => {
      const k = await keyPromise;
      return crypto.subtle.sign("HMAC", k, input);
    }, "hash")
  };
}
__name(createHMAC, "createHMAC");
async function hkdf(salt, ikm) {
  const prkhPromise = createHMAC(salt).hash(ikm).then((prk) => createHMAC(prk));
  return {
    extract: /* @__PURE__ */ __name(async (info, len) => {
      const prkh = await prkhPromise;
      const blocks = await Array.from({ length: Math.ceil(len / 32) }, (_, i) => i).reduce(async (acc, i) => {
        const previous = await acc;
        const hash = await prkh.hash(new Uint8Array([...previous.at(-1) ?? [], ...info, i + 1]));
        return [...previous, new Uint8Array(hash)];
      }, Promise.resolve([]));
      return concatUint8Arrays(blocks).slice(0, len);
    }, "extract")
  };
}
__name(hkdf, "hkdf");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/info.js
function createKeyInfo(clientPublic, serverPublic) {
  return new Uint8Array([
    ...stringToUint8Array("WebPush: info\0"),
    ...clientPublic,
    ...serverPublic
  ]);
}
__name(createKeyInfo, "createKeyInfo");
function createInfo(type) {
  return stringToUint8Array(`Content-Encoding: ${type}\0`);
}
__name(createInfo, "createInfo");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/local-keys.js
async function generateLocalKeys() {
  const keyPair = await crypto.subtle.generateKey({
    name: "ECDH",
    namedCurve: "P-256"
  }, false, ["deriveBits"]);
  return {
    privateKey: keyPair.privateKey,
    publicKeyBytes: new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey))
  };
}
__name(generateLocalKeys, "generateLocalKeys");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/salt.js
async function getSalt() {
  return crypto.getRandomValues(new Uint8Array(16));
}
__name(getSalt, "getSalt");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/encrypt.js
var recordSize = 4096;
var headerSize = 21 + 65;
var maxPlaintextSize = recordSize - headerSize - 17;
async function encryptNotification(subscription, plaintext, options = {}) {
  invariant(plaintext.byteLength <= maxPlaintextSize, `Payload is ${plaintext.byteLength} bytes, the maximum is ${maxPlaintextSize}`);
  const clientKeys = await deriveClientKeys(subscription);
  const salt = await getSalt();
  const localKeys = await generateLocalKeys();
  const sharedSecret = await crypto.subtle.deriveBits({
    name: "ECDH",
    public: clientKeys.publicKey
  }, localKeys.privateKey, 256);
  const keyInfo = createKeyInfo(clientKeys.publicKeyBytes, localKeys.publicKeyBytes);
  const cekInfo = createInfo("aes128gcm");
  const nonceInfo = createInfo("nonce");
  const ikmHkdf = await hkdf(clientKeys.authSecretBytes, sharedSecret);
  const ikm = await ikmHkdf.extract(keyInfo, 32);
  const messageHkdf = await hkdf(salt, ikm);
  const cekBytes = await messageHkdf.extract(cekInfo, 16);
  const nonceBytes = await messageHkdf.extract(nonceInfo, 12);
  const cekCryptoKey = await crypto.subtle.importKey("raw", cekBytes, {
    name: "AES-GCM",
    length: 128
  }, false, ["encrypt"]);
  const padTo = options.pad ?? true ? maxPlaintextSize : plaintext.byteLength;
  const padded = new Uint8Array(padTo + 1);
  padded.set(plaintext);
  padded[plaintext.byteLength] = 2;
  const encrypted = await crypto.subtle.encrypt({
    name: "AES-GCM",
    iv: nonceBytes
  }, cekCryptoKey, padded);
  return new Uint8Array([
    ...salt,
    ...encodeRecordSize(recordSize),
    localKeys.publicKeyBytes.byteLength,
    ...localKeys.publicKeyBytes,
    ...new Uint8Array(encrypted)
  ]);
}
__name(encryptNotification, "encryptNotification");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/base64.js
function encodeBase64Url(value) {
  return uint8ArrayToBase64(toUint8Array(value), { urlSafe: true });
}
__name(encodeBase64Url, "encodeBase64Url");
function objectToBase64Url(obj) {
  return encodeBase64Url(stringToUint8Array(JSON.stringify(obj)));
}
__name(objectToBase64Url, "objectToBase64Url");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/jwt.js
async function sign(payload, key) {
  const headerStr = objectToBase64Url({
    typ: "JWT",
    alg: "ES256"
  });
  const payloadStr = objectToBase64Url({
    iat: Math.floor(Date.now() / 1e3),
    ...payload
  });
  const dataStr = `${headerStr}.${payloadStr}`;
  const signature = await crypto.subtle.sign({
    name: "ECDSA",
    hash: "SHA-256"
  }, key, stringToUint8Array(dataStr));
  return `${dataStr}.${encodeBase64Url(signature)}`;
}
__name(sign, "sign");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/vapid.js
async function vapidHeaders(subscription, vapid) {
  invariant(vapid.subject, "Vapid subject is empty");
  invariant(vapid.privateKey, "Vapid private key is empty");
  invariant(vapid.publicKey, "Vapid public key is empty");
  const endpoint = new URL(subscription.endpoint);
  invariant(endpoint.protocol === "https:", `Subscription endpoint is not https: ${endpoint.protocol}`);
  const vapidPublicKeyBytes = base64ToUint8Array(vapid.publicKey);
  const publicKey = await crypto.subtle.importKey("jwk", {
    kty: "EC",
    crv: "P-256",
    x: encodeBase64Url(vapidPublicKeyBytes.slice(1, 33)),
    y: encodeBase64Url(vapidPublicKeyBytes.slice(33, 65)),
    d: vapid.privateKey
  }, {
    name: "ECDSA",
    namedCurve: "P-256"
  }, false, ["sign"]);
  const jwt = await sign({
    aud: endpoint.origin,
    exp: Math.floor(Date.now() / 1e3) + 12 * 60 * 60,
    sub: vapid.subject
  }, publicKey);
  return {
    headers: {
      authorization: `vapid t=${jwt}, k=${vapid.publicKey}`
    }
  };
}
__name(vapidHeaders, "vapidHeaders");

// ../../post96/notifications/node_modules/@block65/webcrypto-web-push/dist/lib/payload.js
async function buildPushPayload(message, subscription, vapid) {
  const { headers } = await vapidHeaders(subscription, vapid);
  const body = await encryptNotification(subscription, stringToUint8Array(
    // if its a primitive, convert to string, otherwise stringify
    typeof message.data === "string" || typeof message.data === "number" ? message.data.toString() : JSON.stringify(message.data)
  ));
  return {
    headers: {
      ...headers,
      ttl: (message.options?.ttl || 60).toString(),
      ...message.options?.urgency && {
        urgency: message.options.urgency
      },
      ...message.options?.topic && {
        topic: message.options.topic
      },
      "content-encoding": "aes128gcm",
      "content-length": body.byteLength.toString(),
      "content-type": "application/octet-stream"
    },
    method: "post",
    body
  };
}
__name(buildPushPayload, "buildPushPayload");

// scanner.mjs
function messages(orderId, revisions) {
  const events = [];
  let previous = null;
  let finalizedBefore = false;
  for (const row of [...revisions].sort((a, b) => a.revision - b.revision)) {
    if (row.orderStage === "finalized" && (Number(row.revision) === 1 || previous?.orderStage === "pending")) {
      const date = /* @__PURE__ */ new Date(row.date + "T12:00:00Z");
      if (Number.isNaN(date.valueOf())) throw Error("Invalid order date");
      const day = "\u65E5\u4E00\u4E8C\u4E09\u56DB\u4E94\u516D"[date.getUTCDay()];
      const title = row.date.replace(/^(\d+)-(\d+)-(\d+)$/, (_, y, m, d) => y + "\u5E74" + Number(m) + "\u6708" + Number(d) + "\u65E5") + "\uFF08\u661F\u671F" + day + "\uFF09\u8BA2\u5355" + (finalizedBefore ? "\u5DF2\u91CD\u65B0\u5B9A\u7A3F" : "\u5DF2\u5B9A\u7A3F");
      events.push({
        id: orderId + "/" + row.mutationId,
        actor: row.updatedBy,
        time: row.updatedAt,
        title,
        body: row.updatedByName + "\u5DF2\u786E\u8BA4\u6574\u5355\uFF0C\u70B9\u5F00\u67E5\u770B\u3002"
      });
    }
    if (row.orderStage === "finalized") finalizedBefore = true;
    previous = row;
  }
  return events;
}
__name(messages, "messages");

// worker.mjs
var origin = "https://q414994573.github.io";
var project = "chuanchuanxiang-order";
var root = "https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents";
var bytes = new TextEncoder();
var base64url = /* @__PURE__ */ __name((data) => btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""), "base64url");
var encode = /* @__PURE__ */ __name((value) => base64url(bytes.encode(JSON.stringify(value))), "encode");
async function json(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw Error("Upstream HTTP " + response.status);
  return response.json();
}
__name(json, "json");
var oauth;
async function reader(env) {
  const now = Math.floor(Date.now() / 1e3);
  if (oauth?.expires > now + 120) return oauth.token;
  const url = "https://oauth2.googleapis.com/token";
  const key = JSON.parse(env.FIRESTORE_READER);
  const claim = encode({ alg: "RS256", typ: "JWT" }) + "." + encode({ iss: key.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: url, iat: now, exp: now + 3600 });
  const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const signing = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signing, bytes.encode(claim));
  const data = await json(url, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: claim + "." + base64url(signature) }) });
  oauth = { token: data.access_token, expires: now + data.expires_in };
  return oauth.token;
}
__name(reader, "reader");
var active = /* @__PURE__ */ __name((fields2) => fields2?.active?.booleanValue === true && ["owner", "editor"].includes(fields2.role?.stringValue), "active");
async function user(request) {
  const auth = request.headers.get("Authorization") || "";
  const part = auth.split(".")[1];
  if (!part) return null;
  let uid;
  try {
    uid = JSON.parse(atob(part.replaceAll("-", "+").replaceAll("_", "/"))).sub;
  } catch {
    return null;
  }
  if (typeof uid !== "string" || !/^[\w-]{1,128}$/.test(uid)) return null;
  const response = await fetch(root + "/members/" + uid, { headers: { Authorization: auth } });
  return response.ok && active((await response.json()).fields) ? uid : null;
}
__name(user, "user");
function valid(sub) {
  let url;
  try {
    url = new URL(sub.endpoint);
  } catch {
    return false;
  }
  return url.protocol === "https:" && !url.port && !url.username && !url.password && ["web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com"].some((h) => url.hostname === h || h === "web.push.apple.com" && url.hostname.endsWith("." + h)) && /^[\w-]{87}$/.test(sub.keys?.p256dh) && /^[\w-]{22}$/.test(sub.keys?.auth);
}
__name(valid, "valid");
var fields = ["date", "orderStage", "revision", "updatedAt", "updatedBy", "updatedByName", "mutationId"];
async function orderEvents(id, headers) {
  const records = [];
  let page;
  do {
    const url = new URL(root + "/orders/" + id + "/revisions");
    url.searchParams.set("pageSize", "100");
    for (const field of fields) url.searchParams.append("mask.fieldPaths", field);
    if (page) url.searchParams.set("pageToken", page);
    const data = await json(url, { headers });
    for (const doc of data.documents || []) records.push(Object.fromEntries(fields.map((k) => [k, Object.values(doc.fields[k] || {})[0]])));
    page = data.nextPageToken;
  } while (page);
  return messages(id, records);
}
__name(orderEvents, "orderEvents");
async function enqueue(db, event) {
  const time = new Date(event.time).toISOString();
  await db.prepare("INSERT OR IGNORE INTO deliveries(endpoint,event,payload) SELECT endpoint,?,? FROM devices WHERE uid<>? AND since<=?").bind(event.id, JSON.stringify({ title: event.title, body: event.body, tag: event.id, expires: Date.parse(time) + 864e5 }), event.actor, time).run();
}
__name(enqueue, "enqueue");
async function scan(env) {
  const db = env.DB;
  if (!await db.prepare("SELECT 1 FROM devices LIMIT 1").first()) return;
  const end = (/* @__PURE__ */ new Date()).toISOString();
  const checkpoint = await db.prepare("SELECT value FROM state WHERE name='cursor'").first();
  const since = checkpoint ? new Date(Date.parse(checkpoint.value) - 12e4).toISOString() : (await db.prepare("SELECT MIN(since) AS value FROM devices").first()).value;
  const headers = { Authorization: "Bearer " + await reader(env) };
  const query = { from: [{ collectionId: "orders" }], select: { fields: [{ fieldPath: "updatedAt" }] }, where: { fieldFilter: {
    field: { fieldPath: "updatedAt" },
    op: "GREATER_THAN_OR_EQUAL",
    value: { timestampValue: since }
  } } };
  const orders = await json(root + ":runQuery", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ structuredQuery: query }) });
  for (const { document } of orders) {
    if (!document) continue;
    const id = document.name.split("/").pop();
    if (!/^count-[\w-]+$/.test(id)) continue;
    for (const event of await orderEvents(id, headers)) {
      if (new Date(event.time).toISOString() >= since) await enqueue(db, event);
    }
  }
  await db.prepare("INSERT INTO state VALUES('cursor',?) ON CONFLICT(name) DO UPDATE SET value=max(value,excluded.value)").bind(end).run();
  await deliver(db, env, headers);
}
__name(scan, "scan");
async function deliver(db, env, headers, eventId = null) {
  const { results } = await db.prepare("SELECT d.endpoint,d.event,d.payload,s.uid,s.subscription FROM deliveries d JOIN devices s USING(endpoint) WHERE done=0 AND lease<=? AND (? IS NULL OR d.event=?) ORDER BY d.lease,d.rowid LIMIT 15").bind(Date.now(), eventId, eventId).all();
  for (const item of results) {
    const now = Date.now(), lease = now + 9e4;
    const locked = await db.prepare("UPDATE deliveries SET lease=? WHERE endpoint=? AND event=? AND done=0 AND lease<=?").bind(lease, item.endpoint, item.event, now).run();
    if (!locked.meta.changes) continue;
    const record = JSON.parse(item.payload);
    const expires = record.expires ?? now + 864e5;
    const attempts = (record.attempts || 0) + 1;
    const update = /* @__PURE__ */ __name((done, next) => db.prepare("UPDATE deliveries SET done=?,lease=?,payload=? WHERE endpoint=? AND event=? AND done=0 AND lease=?").bind(done, next, JSON.stringify({ ...record, expires, attempts }), item.endpoint, item.event, lease).run(), "update");
    if (now >= expires) {
      await update(2, 0);
      continue;
    }
    let delay = Math.min(36e5, 9e4 * 2 ** Math.min(attempts - 1, 6));
    try {
      const member = await fetch(root + "/members/" + encodeURIComponent(item.uid), { headers });
      if (member.status === 404 || member.ok && !active((await member.json()).fields)) {
        await db.prepare("DELETE FROM devices WHERE endpoint=? AND uid=?").bind(item.endpoint, item.uid).run();
        continue;
      }
      if (!member.ok) throw Error("membership check unavailable");
      const payload = await buildPushPayload({ data: { title: record.title, body: record.body, tag: record.tag }, options: { ttl: Math.ceil((expires - now) / 1e3) } }, JSON.parse(item.subscription), {
        publicKey: env.VAPID_PUBLIC,
        privateKey: env.VAPID_PRIVATE,
        subject: env.VAPID_SUBJECT
      });
      const result = await fetch(item.endpoint, { ...payload, redirect: "error" });
      if (result.status === 404 || result.status === 410) {
        await db.prepare("DELETE FROM devices WHERE endpoint=? AND uid=?").bind(item.endpoint, item.uid).run();
        continue;
      }
      if (result.ok) {
        await update(1, 0);
        continue;
      }
      if (result.status === 400 || result.status === 413) {
        await update(2, 0);
        continue;
      }
      if (result.status === 401 || result.status === 403) delay = Math.max(delay, 36e5);
      if (result.status === 429 || result.status === 503) {
        const after = result.headers.get("Retry-After");
        if (after) {
          const retry = /^\d+$/.test(after) ? Number(after) * 1e3 : Date.parse(after) - now;
          if (Number.isFinite(retry)) delay = Math.max(delay, retry);
        }
      }
    } catch {
    }
    await update(0, Math.min(expires, now + delay));
  }
}
__name(deliver, "deliver");
var worker_default = {
  async scheduled(_event, env) {
    await scan(env);
  },
  async fetch(req, env) {
    const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Cache-Control": "no-store" };
    const reply = /* @__PURE__ */ __name((status, data) => new Response(data ? JSON.stringify(data) : null, { status, headers: cors }), "reply");
    if (req.headers.get("Origin") !== origin) return reply(403);
    if (req.method === "OPTIONS") return reply(204);
    if (req.method !== "POST") return reply(405);
    const uid = await user(req);
    if (!uid) return reply(403);
    const path = new URL(req.url).pathname;
    if (path === "/key") return reply(200, { key: env.VAPID_PUBLIC });
    if (path === "/finalized") {
      const data = await req.json().catch(() => null);
      if (typeof data?.orderId !== "string" || !/^count-[\w-]{1,150}$/.test(data.orderId) || typeof data.mutationId !== "string" || !/^[-\w]{1,128}$/.test(data.mutationId)) return reply(400);
      if (!await env.DB.prepare("SELECT 1 FROM devices LIMIT 1").first()) return reply(204);
      const headers = { Authorization: "Bearer " + await reader(env) };
      const event = (await orderEvents(data.orderId, headers)).find((e) => e.actor === uid && e.id === data.orderId + "/" + data.mutationId);
      if (!event) return reply(409);
      await enqueue(env.DB, event);
      await deliver(env.DB, env, headers, event.id);
      return reply(204);
    }
    const sub = await req.json().catch(() => null);
    if (!valid(sub)) return reply(400);
    if (path === "/subscribe") {
      await env.DB.prepare("INSERT INTO devices VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription WHERE devices.uid=excluded.uid").bind(sub.endpoint, uid, JSON.stringify(sub), (/* @__PURE__ */ new Date()).toISOString()).run();
      const row = await env.DB.prepare("SELECT uid FROM devices WHERE endpoint=?").bind(sub.endpoint).first();
      return reply(row?.uid === uid ? 204 : 409);
    }
    if (path === "/unsubscribe") {
      await env.DB.prepare("DELETE FROM devices WHERE endpoint=? AND uid=?").bind(sub.endpoint, uid).run();
      return reply(204);
    }
    return reply(404);
  }
};
export {
  worker_default as default
};

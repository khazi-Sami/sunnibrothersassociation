import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { decryptGoogleRefreshToken, encryptGoogleRefreshToken } from "../lib/googleMeetCrypto.ts";

test("encrypts Google refresh tokens with authenticated encryption and decrypts them", () => {
  const key = randomBytes(32).toString("base64");
  const secret = "google-refresh-token-example";
  const ciphertext = encryptGoogleRefreshToken(secret, key);
  assert.notEqual(ciphertext, secret);
  assert.equal(decryptGoogleRefreshToken(ciphertext, key), secret);
});

test("rejects a modified token or a token encrypted under a different key", () => {
  const key = randomBytes(32).toString("base64");
  const otherKey = randomBytes(32).toString("base64");
  const ciphertext = encryptGoogleRefreshToken("refresh", key);
  const parts = ciphertext.split(".");
  const tamperedCiphertext = Buffer.from(parts[2], "base64url");
  tamperedCiphertext[0] ^= 1;
  parts[2] = tamperedCiphertext.toString("base64url");
  assert.throws(() => decryptGoogleRefreshToken(parts.join("."), key));
  assert.throws(() => decryptGoogleRefreshToken(ciphertext, otherKey));
});

test("requires a valid 32-byte key", () => {
  assert.throws(() => encryptGoogleRefreshToken("refresh", Buffer.from("too-short").toString("base64")), /32-byte/);
});

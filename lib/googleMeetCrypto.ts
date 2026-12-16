import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { GoogleMeetError } from "./googleMeetProvider";

function encryptionKey(encoded = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY) {
  if (!encoded) throw new GoogleMeetError("GOOGLE_ENCRYPTION_NOT_CONFIGURED", "Google token encryption is not configured.");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new GoogleMeetError("GOOGLE_ENCRYPTION_KEY_INVALID", "Google token encryption key must be base64 encoded 32-byte data.");
  return key;
}

export function encryptGoogleRefreshToken(token: string, encodedKey?: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(encodedKey), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString("base64url")).join(".");
}

export function decryptGoogleRefreshToken(value: string, encodedKey?: string) {
  const [ivValue, tagValue, ciphertextValue] = value.split(".");
  if (!ivValue || !tagValue || !ciphertextValue) throw new GoogleMeetError("GOOGLE_TOKEN_INVALID", "Saved Google authorization needs to be reconnected.");
  const key = encryptionKey(encodedKey);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ciphertextValue, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new GoogleMeetError("GOOGLE_TOKEN_INVALID", "Saved Google authorization needs to be reconnected.");
  }
}

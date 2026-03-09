import { describe, it, expect } from 'vitest';
import { encrypt, decrypt } from '../engine/cryptoUtils';

describe('cryptoUtils', () => {
  it('should encrypt and decrypt data with a password', async () => {
    const original = new Uint8Array([72, 101, 108, 108, 111]); // "Hello"
    const password = 'testpassword123';

    const encrypted = await encrypt(original, password);
    expect(encrypted.length).toBeGreaterThan(original.length);

    const decrypted = await decrypt(encrypted, password);
    expect(decrypted).toEqual(original);
  });

  it('should produce different ciphertexts for the same plaintext (random salt/IV)', async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    const password = 'password';

    const enc1 = await encrypt(data, password);
    const enc2 = await encrypt(data, password);

    // They should differ because of random salt and IV
    expect(enc1).not.toEqual(enc2);

    // But both should decrypt correctly
    const dec1 = await decrypt(enc1, password);
    const dec2 = await decrypt(enc2, password);
    expect(dec1).toEqual(data);
    expect(dec2).toEqual(data);
  });

  it('should throw on wrong password', async () => {
    const data = new Uint8Array([10, 20, 30]);
    const encrypted = await encrypt(data, 'correct-password');

    await expect(decrypt(encrypted, 'wrong-password')).rejects.toThrow(
      'Wrong password or corrupted data',
    );
  });

  it('should throw on truncated payload', async () => {
    const short = new Uint8Array([1, 2, 3]);
    await expect(decrypt(short, 'pass')).rejects.toThrow('Payload too short');
  });

  it('should handle empty data', async () => {
    const empty = new Uint8Array(0);
    const password = 'test1234';

    const encrypted = await encrypt(empty, password);
    const decrypted = await decrypt(encrypted, password);
    expect(decrypted).toEqual(empty);
  });

  it('should handle large data (1MB)', async () => {
    const large = new Uint8Array(1024 * 1024);
    for (let i = 0; i < large.length; i++) large[i] = i % 256;

    const password = 'largedata';
    const encrypted = await encrypt(large, password);
    const decrypted = await decrypt(encrypted, password);
    expect(decrypted).toEqual(large);
  });
});

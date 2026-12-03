import { afterEach, describe, expect, it, vi } from 'vitest';

// A Firebase kit faked down to what account deletion touches (the web path: Google's popup asks for the account again).
const calls: string[] = [];
const deleteUser = vi.fn(async () => void calls.push('deleteUser'));
const kit = {
  auth: { currentUser: { uid: 'u1' } },
  authMod: {
    GoogleAuthProvider: class {},
    reauthenticateWithPopup: vi.fn(async () => void calls.push('reauth')),
    deleteUser,
  },
  db: {},
  dbMod: { doc: vi.fn(() => ({})), deleteDoc: vi.fn(async () => void calls.push('deleteDoc')) },
};
vi.mock('@/platform/firebase', () => ({ firebase: async () => kit, firebaseConfigured: () => true }));

const { account, resetAccountForTests } = await import('@/platform/account');

afterEach(() => {
  calls.length = 0;
  resetAccountForTests();
});

describe('account deletion', () => {
  it('deletes only the account (the server trigger removes the save), so a failure leaves the cloud save where it was', async () => {
    expect(await account.deleteAccount()).toBe('deleted');
    expect(calls).toEqual(['reauth', 'deleteUser']);
    deleteUser.mockRejectedValueOnce(new Error('auth/network-request-failed'));
    expect(await account.deleteAccount()).toBe('failed');
    expect(calls).toEqual(['reauth', 'deleteUser', 'reauth']);
  });
});

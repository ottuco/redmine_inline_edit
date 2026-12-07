// The demo people of test/e2e_seed.rb (fictional; the password exists only in the throwaway test database).
export const PASSWORD = 'demo-pass-123';

export const USERS = {
  sara: { login: 'sara', name: 'Sara Khan' },
  karim: { login: 'karim', name: 'Karim Aziz' },
} as const;

export type UserKey = keyof typeof USERS;

export const PROJECT = 'inline-demo';

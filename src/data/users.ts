/**
 * Test data for user credentials.
 * Separating data from test logic makes maintenance easier
 * and avoids hardcoding in spec files.
 */

import { envConfig } from '../utils/envConfig';

export interface UserCredentials {
  email: string;
  password: string;
}

/** Credentials sourced from the .env file (UAT admin user) */
export const validUser: UserCredentials = {
  email: envConfig.credentials.email,
  password: envConfig.credentials.password,
};

/** Users with intentionally invalid credentials for negative tests */
export const invalidUsers = {
  wrongPassword: {
    email: envConfig.credentials.email,
    password: 'WrongPassword999!',
  } as UserCredentials,

  wrongEmail: {
    email: 'nonexistent.user@checkster.test',
    password: envConfig.credentials.password,
  } as UserCredentials,

  emptyCredentials: {
    email: '',
    password: '',
  } as UserCredentials,

  invalidEmailFormat: {
    email: 'not-an-email',
    password: envConfig.credentials.password,
  } as UserCredentials,
} as const;

import { hc, type ClientRequestOptions } from 'hono/client';
import type { AppType } from 'backend';

export const createClient = (options?: ClientRequestOptions) => hc<AppType>('/', options);

export const client = createClient();

import { DurableObject } from 'cloudflare:workers';
import worker, { createHomeOriginRegistryHandler } from './worker.js';

export class HomeOriginRegistry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this._handle = createHomeOriginRegistryHandler(ctx.storage);
  }

  async fetch(request) {
    return this._handle(request);
  }
}

export default worker;

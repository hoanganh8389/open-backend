// [2026-12-31 03:58 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-322 modules-off-per-server — the serving-server scope (L-316 / L-318) moved to its own file so that
//   module-registry can read it without importing actions.ts (actions.ts imports module-registry). Set by the routes of mountActions and by MCP.
import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Scope of the request being served: the serving server's actions and its HTTP server object. Read it through `servingActions()` / `servingServer()`.
 * @bizcity-role RNT
 */
export interface ServingScope { actions: ReadonlySet<object>; server?: object }

/**
 * The AsyncLocalStorage behind `servingActions()` / `servingServer()` / `runWithActions()`.
 * @bizcity-role RNT
 */
export const servingScope = new AsyncLocalStorage<ServingScope>();

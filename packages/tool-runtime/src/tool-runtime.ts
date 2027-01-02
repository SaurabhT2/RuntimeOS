import { randomUUID } from "node:crypto";

export type JsonSchema = { readonly type?: "object" | "array" | "string" | "number" | "integer" | "boolean" | "null"; readonly properties?: Readonly<Record<string, JsonSchema>>; readonly required?: readonly string[]; readonly additionalProperties?: boolean; readonly items?: JsonSchema; readonly enum?: readonly unknown[]; readonly minLength?: number; readonly maxLength?: number; readonly minimum?: number; readonly maximum?: number; readonly minItems?: number; readonly maxItems?: number; };
export interface ToolInvocationPrincipal { readonly tenantId: string; readonly workspaceId: string; readonly principalId: string; readonly principalType: "user" | "application"; readonly agentId: string; readonly agentVersion: string; readonly taskId: string; readonly runId: string; readonly traceId: string; readonly correlationId: string; }
export type ToolExecutor = (input: unknown, context: { readonly principal: ToolInvocationPrincipal; readonly signal: AbortSignal }) => Promise<unknown>;
export interface ToolDefinition { readonly id: string; readonly version: string; readonly capability: string; readonly inputSchema: JsonSchema; readonly outputSchema: JsonSchema; readonly timeoutMs: number; readonly execute: ToolExecutor; }
export interface ToolInvocationInput { readonly toolId: string; readonly toolVersion: string; readonly arguments: unknown; readonly principal: ToolInvocationPrincipal; readonly idempotencyKey: string; readonly signal?: AbortSignal; }
export interface ToolInvocationAuthorization { readonly allowed: boolean; readonly policyVersion: string; readonly reasonCode?: string; }
export type ToolInvocationAuthorizer = (input: { readonly tool: ToolDefinition; readonly principal: ToolInvocationPrincipal; readonly signal: AbortSignal }) => Promise<ToolInvocationAuthorization>;
export interface ToolAuditEvent { readonly eventId: string; readonly at: string; readonly outcome: "authorized" | "denied" | "succeeded" | "failed"; readonly toolId: string; readonly toolVersion: string; readonly capability: string; readonly tenantId: string; readonly workspaceId: string; readonly principalId: string; readonly agentId: string; readonly taskId: string; readonly runId: string; readonly traceId: string; readonly correlationId: string; readonly policyVersion: string; readonly reasonCode?: string; readonly durationMs?: number; }
export interface ToolAuditSink { append(event: ToolAuditEvent): Promise<void>; }

export class ToolInvocationRuntimeError extends Error { readonly code: string; constructor(code: string, message: string) { super(message); this.name = "ToolInvocationRuntimeError"; this.code = code; } }
function freeze<T>(value: T): T { if (value !== null && typeof value === "object" && !Object.isFrozen(value)) { Object.freeze(value); for (const child of Object.values(value as Record<string, unknown>)) freeze(child); } return value; }
function validJson(value: unknown, depth = 0): boolean { if (depth > 32) return false; if (value === null || typeof value === "string" || typeof value === "boolean") return true; if (typeof value === "number") return Number.isFinite(value); if (Array.isArray(value)) return value.every((item) => validJson(item, depth + 1)); if (typeof value === "object") { const proto = Object.getPrototypeOf(value); return (proto === Object.prototype || proto === null) && Object.entries(value as Record<string, unknown>).every(([key, item]) => !["__proto__", "constructor", "prototype"].includes(key) && validJson(item, depth + 1)); } return false; }
function validate(value: unknown, schema: JsonSchema, path = "$"): void {
  const fail = (): never => { throw new ToolInvocationRuntimeError("TOOL_SCHEMA_VALIDATION_FAILED", "Value does not satisfy schema at " + path + "."); };
  if (schema.enum && !schema.enum.some((candidate) => JSON.stringify(candidate) === JSON.stringify(value))) fail();
  switch (schema.type) {
    case "null": if (value !== null) fail(); return;
    case "boolean": if (typeof value !== "boolean") fail(); return;
    case "string": if (typeof value !== "string" || (schema.minLength !== undefined && value.length < schema.minLength) || (schema.maxLength !== undefined && value.length > schema.maxLength)) fail(); return;
    case "number": case "integer": if (typeof value !== "number" || !Number.isFinite(value) || (schema.type === "integer" && !Number.isInteger(value)) || (schema.minimum !== undefined && value < schema.minimum) || (schema.maximum !== undefined && value > schema.maximum)) fail(); return;
    case "array": if (!Array.isArray(value) || (schema.minItems !== undefined && value.length < schema.minItems) || (schema.maxItems !== undefined && value.length > schema.maxItems)) fail(); if (schema.items) (value as unknown[]).forEach((item: unknown, i: number) => validate(item, schema.items!, path + "[" + i + "]")); return;
    case "object": if (value === null || typeof value !== "object" || Array.isArray(value)) fail(); { const record = value as Record<string, unknown>; for (const key of schema.required ?? []) if (!Object.prototype.hasOwnProperty.call(record, key)) fail(); for (const [key, item] of Object.entries(record)) { const child = schema.properties?.[key]; if (!child && schema.additionalProperties === false) fail(); if (child) validate(item, child, path + "." + key); } } return;
    default: return;
  }
}
function principalValid(p: ToolInvocationPrincipal): boolean { return [p.tenantId,p.workspaceId,p.principalId,p.agentId,p.agentVersion,p.taskId,p.runId,p.traceId,p.correlationId].every((v) => typeof v === "string" && v.trim()) && (p.principalType === "user" || p.principalType === "application"); }

export class InMemoryToolRegistry {
  private readonly definitions = new Map<string, ToolDefinition>();
  register(definition: ToolDefinition): void {
    if (!/^[a-z][a-z0-9._-]{1,127}$/.test(definition.id) || !/^\d+\.\d+\.\d+$/.test(definition.version) || !definition.capability.trim() || !Number.isInteger(definition.timeoutMs) || definition.timeoutMs < 1 || definition.timeoutMs > 2_147_483_647 || typeof definition.execute !== "function" || !definition.inputSchema || !definition.outputSchema) throw new ToolInvocationRuntimeError("TOOL_DEFINITION_INVALID", "Tool definition is malformed.");
    const key = definition.id + "@" + definition.version; if (this.definitions.has(key)) throw new ToolInvocationRuntimeError("TOOL_VERSION_DUPLICATE", "Tool version is already registered."); this.definitions.set(key, freeze({ ...definition }));
  }
  get(id: string, version: string): ToolDefinition | undefined { return this.definitions.get(id + "@" + version); }
  list(): readonly Pick<ToolDefinition,"id"|"version"|"capability">[] { return Object.freeze([...this.definitions.values()].map(({id,version,capability}) => Object.freeze({id,version,capability}))); }
}

export class ToolInvocationRuntime {
  private readonly registry: InMemoryToolRegistry; private readonly authorize: ToolInvocationAuthorizer; private readonly audit: ToolAuditSink; private readonly now: () => number; private readonly generateId: () => string; private readonly usedKeys = new Map<string,number>(); private readonly maxRecords: number; private readonly retentionMs: number;
  constructor(options: { registry: InMemoryToolRegistry; authorize: ToolInvocationAuthorizer; audit: ToolAuditSink; now?: () => number; generateId?: () => string; maxRecords?: number; retentionMs?: number; }) { this.registry=options.registry; this.authorize=options.authorize; this.audit=options.audit; this.now=options.now??Date.now; this.generateId=options.generateId??randomUUID; this.maxRecords=options.maxRecords??10_000; this.retentionMs=options.retentionMs??900_000; }
  async invoke(input: ToolInvocationInput): Promise<unknown> {
    if (!principalValid(input.principal) || !input.idempotencyKey.trim()) throw new ToolInvocationRuntimeError("TOOL_INVOCATION_CONTEXT_INVALID","Authenticated invocation context and idempotency key are required.");
    const tool=this.registry.get(input.toolId,input.toolVersion); if (!tool) throw new ToolInvocationRuntimeError("TOOL_VERSION_UNAVAILABLE","Requested tool version is not registered.");
    if (!validJson(input.arguments)) throw new ToolInvocationRuntimeError("TOOL_ARGUMENTS_INVALID","Tool arguments must be bounded JSON data."); validate(input.arguments,tool.inputSchema);
    if (JSON.stringify(input.arguments).length>256_000) throw new ToolInvocationRuntimeError("TOOL_ARGUMENTS_TOO_LARGE","Tool arguments exceed the 256 KB limit.");
    const now=this.now(); for (const [key,created] of this.usedKeys) if(now-created>this.retentionMs)this.usedKeys.delete(key);
    const replayKey=[input.principal.tenantId,input.principal.workspaceId,input.principal.principalId,input.principal.runId,input.principal.taskId,input.toolId,input.toolVersion,input.idempotencyKey].join("\u0000");
    if(this.usedKeys.has(replayKey))throw new ToolInvocationRuntimeError("TOOL_INVOCATION_REPLAYED","Tool invocation idempotency key has already been used.");
    if(this.usedKeys.size>=this.maxRecords)throw new ToolInvocationRuntimeError("TOOL_INVOCATION_CAPACITY_EXCEEDED","Tool invocation replay-protection capacity is exhausted."); this.usedKeys.set(replayKey,now);
    const controller=new AbortController(); const relay=()=>controller.abort(input.signal?.reason); if(input.signal?.aborted)relay(); else input.signal?.addEventListener("abort",relay,{once:true});
    const timer=setTimeout(()=>controller.abort(new Error("Tool deadline exceeded")),tool.timeoutMs); const started=this.now();
    const base={toolId:tool.id,toolVersion:tool.version,capability:tool.capability,tenantId:input.principal.tenantId,workspaceId:input.principal.workspaceId,principalId:input.principal.principalId,agentId:input.principal.agentId,taskId:input.principal.taskId,runId:input.principal.runId,traceId:input.principal.traceId,correlationId:input.principal.correlationId};
    const append=async(outcome:ToolAuditEvent["outcome"],policyVersion:string,reasonCode?:string,durationMs?:number)=>this.audit.append(freeze({...base,eventId:this.generateId(),at:new Date(this.now()).toISOString(),outcome,policyVersion,...(reasonCode?{reasonCode}:{}),...(durationMs!==undefined?{durationMs}:{})}));
    const deadline=<T>(promise:Promise<T>)=>new Promise<T>((resolve,reject)=>{const aborted=()=>reject(new ToolInvocationRuntimeError("TOOL_TIMEOUT_OR_CANCELLED","Tool invocation was cancelled or exceeded its deadline."));if(controller.signal.aborted){aborted();return;}controller.signal.addEventListener("abort",aborted,{once:true});promise.then(v=>{controller.signal.removeEventListener("abort",aborted);resolve(v);},e=>{controller.signal.removeEventListener("abort",aborted);reject(e);});});
    let policyVersion="unavailable";
    try { const decision=await deadline(this.authorize({tool,principal:input.principal,signal:controller.signal})); policyVersion=decision.policyVersion;
      if(!decision.allowed||!decision.policyVersion.trim()){await append("denied",policyVersion,decision.reasonCode??"TOOL_ACCESS_DENIED",this.now()-started);throw new ToolInvocationRuntimeError("TOOL_ACCESS_DENIED","Control Plane denied this exact tool invocation.");}
      await append("authorized",policyVersion); const output=await deadline(tool.execute(input.arguments,{principal:input.principal,signal:controller.signal}));
      if(!validJson(output))throw new ToolInvocationRuntimeError("TOOL_OUTPUT_INVALID","Tool output must be bounded JSON data."); validate(output,tool.outputSchema); await append("succeeded",policyVersion,undefined,this.now()-started); return freeze(output);
    } catch(error) { if(!(error instanceof ToolInvocationRuntimeError&&error.code==="TOOL_ACCESS_DENIED")) await append("failed",policyVersion,error instanceof ToolInvocationRuntimeError?error.code:"TOOL_EXECUTION_FAILED",this.now()-started); throw error; }
    finally {clearTimeout(timer);input.signal?.removeEventListener("abort",relay);}
  }
}

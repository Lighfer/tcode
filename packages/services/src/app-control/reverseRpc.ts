import {
  appControlProtocol,
  appControlCancelMethod,
  appControlCancelParamsSchema,
  type AppControlAction,
  type TCodeProtocolRequest,
} from "@tcode/shared";
import { SessionControlError } from "@tcode/session-control/contracts";
import type { AppControlBinding, AppControlService } from "#src/app-control/contract.js";

interface ReverseClient {
  respond(id: TCodeProtocolRequest["id"], result: unknown): Promise<void>;
  respondError(
    id: TCodeProtocolRequest["id"],
    error: { code: number; message: string },
  ): Promise<void>;
}

async function dispatch(
  service: AppControlService,
  action: AppControlAction,
  value: unknown,
  binding: AppControlBinding,
) {
  const context = await service.bind(binding);
  switch (action) {
    case "listProjects":
      return service.control.listProjects(
        context,
        appControlProtocol.listProjects.params.parse(value).input,
      );
    case "listSessions":
      return service.control.listSessions(
        context,
        appControlProtocol.listSessions.params.parse(value).input,
      );
    case "readSession":
      return service.control.readSession(
        context,
        appControlProtocol.readSession.params.parse(value).input,
      );
    case "createSession":
      return service.control.createSession(
        context,
        appControlProtocol.createSession.params.parse(value).input,
      );
    case "forkSession":
      return service.control.forkSession(
        context,
        appControlProtocol.forkSession.params.parse(value).input,
      );
    case "sendToSession":
      return service.control.sendToSession(
        context,
        appControlProtocol.sendToSession.params.parse(value).input,
      );
    case "waitSessions":
      return service.control.waitSessions(
        context,
        appControlProtocol.waitSessions.params.parse(value).input,
      );
    case "interruptSession":
      return service.control.interruptSession(
        context,
        appControlProtocol.interruptSession.params.parse(value).input,
      );
    case "renameSession":
      return service.control.renameSession(
        context,
        appControlProtocol.renameSession.params.parse(value).input,
      );
    case "openSession":
      return service.control.openSession(
        context,
        appControlProtocol.openSession.params.parse(value).input,
      );
    case "setSessionArchived":
      return service.control.setSessionArchived(
        context,
        appControlProtocol.setSessionArchived.params.parse(value).input,
      );
    case "setSessionPinned":
      return service.control.setSessionPinned(
        context,
        appControlProtocol.setSessionPinned.params.parse(value).input,
      );
  }
}

export function createAppControlReverseRpc(options: {
  client: ReverseClient;
  service: () => AppControlService | undefined;
  bind: (request: {
    callerSessionId: string;
    callId: string;
    turnId?: string;
    trace?: TCodeProtocolRequest["trace"];
    signal: AbortSignal;
  }) => Promise<AppControlBinding>;
  onResponseError: (error: unknown) => void;
}) {
  const pending = new Map<string, { controller: AbortController; binding?: AppControlBinding }>();
  let disposed = false;
  return {
    handle(request: TCodeProtocolRequest): boolean {
      if (request.method === appControlCancelMethod) {
        const parsed = appControlCancelParamsSchema.safeParse(request.params);
        if (!parsed.success) {
          void options.client
            .respondError(request.id, { code: -32602, message: "Invalid appControl cancellation" })
            .catch(options.onResponseError);
          return true;
        }
        const key = JSON.stringify([parsed.data.callerSessionId, parsed.data.callId]);
        const call = pending.get(key);
        try {
          call?.binding?.assertCurrent();
          call?.controller.abort();
          void options.client
            .respond(request.id, { cancelled: Boolean(call) })
            .catch(options.onResponseError);
        } catch (error) {
          options.onResponseError(error);
          void options.client
            .respond(request.id, { cancelled: false })
            .catch(options.onResponseError);
        }
        return true;
      }
      const action = (Object.keys(appControlProtocol) as AppControlAction[]).find(
        (key) => appControlProtocol[key].method === request.method,
      );
      if (!action) return false;
      const entry = appControlProtocol[action];
      const parsed = entry.params.safeParse(request.params);
      if (!parsed.success) {
        void options.client
          .respondError(request.id, { code: -32602, message: "Invalid appControl parameters" })
          .catch(options.onResponseError);
        return true;
      }
      const key = JSON.stringify([parsed.data.callerSessionId, parsed.data.callId]);
      void (async () => {
        if (disposed) throw new SessionControlError("unavailable", "App connection closed");
        if (pending.has(key))
          throw new SessionControlError("conflict", "Tool call is already in flight");
        const service = options.service();
        if (!service)
          throw new SessionControlError("unavailable", "App control is unavailable on this Host");
        const controller = new AbortController();
        const call: { controller: AbortController; binding?: AppControlBinding } = { controller };
        pending.set(key, call);
        try {
          const binding = await options.bind({
            callerSessionId: parsed.data.callerSessionId,
            callId: parsed.data.callId,
            turnId: parsed.data.turnId,
            trace: request.trace,
            signal: controller.signal,
          });
          call.binding = binding;
          binding.assertCurrent();
          if (controller.signal.aborted)
            throw new SessionControlError("cancelled", "App control call cancelled");
          const result = await dispatch(service, action, parsed.data, binding);
          await options.client.respond(request.id, entry.result.parse({ ok: true, result }));
        } finally {
          if (pending.get(key) === call) pending.delete(key);
        }
      })()
        .catch(async (error: unknown) => {
          options.onResponseError(error);
          await options.client.respond(request.id, {
            ok: false,
            error: {
              code: error instanceof SessionControlError ? error.code : "unavailable",
              message: error instanceof SessionControlError ? error.message : "App control failed",
            },
          });
        })
        .catch(options.onResponseError);
      return true;
    },
    dispose() {
      disposed = true;
      for (const call of pending.values()) call.controller.abort();
      pending.clear();
    },
  };
}

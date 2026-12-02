import {
  Emitter,
  VSBuffer,
  SocketProtocol,
  ChannelClient,
  type IMessagePassingProtocol,
  type ISocket,
} from "@lcode/rpc";
import type { IServiceAccessor } from "@lcode/services";
import { RemoteServiceAccess } from "./remoteServiceAccess.js";

export type RemoteWebServiceAccess = IServiceAccessor &
  Pick<ChannelClient, "dispose"> & {
    replaceSocket?: (ws: WebSocket, onClose?: (event: WebSocketConnectionCloseEvent) => void) => void;
    adoptConnectionFrom?: (other: RemoteWebServiceAccess) => void;
  };

export interface WebSocketConnectionCloseEvent {
  code: number;
  reason: string;
  wasClean: boolean;
}

interface WebSocketConnectionOptions {
  onClose?: (event: WebSocketConnectionCloseEvent) => void;
  onOpenSocket?: (socket: WebSocket) => void;
}

interface InternalConnectionHandle {
  client: ChannelClient;
  protocol: IMessagePassingProtocol;
  socket: ISocket | null;
  disposeTransport: () => void;
  adoptInto: (target: ChannelClient, replaceTarget: (next: {
    protocol: IMessagePassingProtocol;
    socket: ISocket | null;
    alreadyInitialized: boolean;
    disposeTransport: () => void;
  }) => void) => void;
}

const CONNECTION_HANDLES = new WeakMap<RemoteWebServiceAccess, InternalConnectionHandle>();

function wrapBrowserWebSocket(ws: WebSocket): ISocket {
  const onData = new Emitter<VSBuffer>();
  const onClose = new Emitter<void>();
  const onEnd = new Emitter<void>();

  ws.binaryType = "arraybuffer";
  ws.addEventListener("message", (e) => {
    onData.fire(VSBuffer.wrap(new Uint8Array(e.data as ArrayBuffer)));
  });
  ws.addEventListener("close", () => {
    onClose.fire();
    onEnd.fire();
  });
  ws.addEventListener("error", () => {
    onClose.fire();
    onEnd.fire();
  });

  return {
    onData: onData.event,
    onClose: onClose.event,
    onEnd: onEnd.event,
    write(buffer: VSBuffer) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(buffer.buffer as Uint8Array<ArrayBuffer>);
      }
    },
    end() {
      ws.close();
    },
    drain() {
      return Promise.resolve();
    },
    dispose() {
      ws.close();
    },
  };
}

function bindWebSocketListeners(
  ws: WebSocket,
  onClose?: (event: WebSocketConnectionCloseEvent) => void,
): void {
  ws.addEventListener("close", (event) => {
    onClose?.({
      code: event.code,
      reason: event.reason,
      wasClean: event.wasClean,
    });
  });
}

export function connectViaWebSocket(
  wsUrl: string,
  options?: WebSocketConnectionOptions,
): Promise<RemoteWebServiceAccess> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let settled = false;

    ws.addEventListener("error", () => {
      if (!settled) {
        reject(new Error(`WebSocket connection failed: ${wsUrl}`));
      }
    });
    ws.addEventListener("close", (event) => {
      options?.onClose?.({
        code: event.code,
        reason: event.reason,
        wasClean: event.wasClean,
      });

      if (!settled) {
        reject(
          new Error(
            event.reason
              ? `WebSocket closed before ready: ${event.reason}`
              : `WebSocket closed before ready (${event.code})`,
          ),
        );
      }
    });

    ws.addEventListener("open", () => {
      settled = true;
      options?.onOpenSocket?.(ws);
      const socket = wrapBrowserWebSocket(ws);
      resolve(connectViaProtocolWithSocket(new SocketProtocol(socket), socket));
    });
  });
}

function connectViaProtocolWithSocket(
  initialProtocol: IMessagePassingProtocol,
  initialSocket: ISocket | null,
): RemoteWebServiceAccess {
  const client = new ChannelClient(initialProtocol);
  let activeProtocol: IMessagePassingProtocol = initialProtocol;
  let activeSocket: ISocket | null = initialSocket;
  let ownsTransport = true;

  const disposeActiveTransport = () => {
    if (!ownsTransport) return;
    (activeProtocol as IMessagePassingProtocol & { dispose?: () => void }).dispose?.();
    activeSocket?.dispose();
    activeSocket = null;
  };

  const applyReplacement = (next: {
    protocol: IMessagePassingProtocol;
    socket: ISocket | null;
    alreadyInitialized: boolean;
    disposeTransport: () => void;
  }) => {
    disposeActiveTransport();
    activeProtocol = next.protocol;
    activeSocket = next.socket;
    ownsTransport = true;
    handle.protocol = next.protocol;
    handle.socket = next.socket;
    client.replaceProtocol(next.protocol, next.alreadyInitialized);
  };

  const access: RemoteWebServiceAccess = Object.assign(new RemoteServiceAccess(client), {
    dispose: (reason?: Error) => {
      client.dispose(reason);
      // ChannelClient 只解除 RPC 监听；WebSocket 必须一起关闭，否则重连会留下幽灵连接。
      disposeActiveTransport();
    },
    replaceSocket: (nextWs: WebSocket, onClose?: (event: WebSocketConnectionCloseEvent) => void) => {
      if (onClose) {
        bindWebSocketListeners(nextWs, onClose);
      }
      const nextSocket = wrapBrowserWebSocket(nextWs);
      const nextProtocol = new SocketProtocol(nextSocket);
      applyReplacement({
        protocol: nextProtocol,
        socket: nextSocket,
        alreadyInitialized: false,
        disposeTransport: () => {
          nextProtocol.dispose();
          nextSocket.dispose();
        },
      });
    },
    adoptConnectionFrom: (other: RemoteWebServiceAccess) => {
      const otherHandle = CONNECTION_HANDLES.get(other);
      if (!otherHandle) {
        throw new Error("Cannot adopt unsupported RPC connection handle");
      }
      otherHandle.adoptInto(client, applyReplacement);
    },
  });

  const handle: InternalConnectionHandle = {
    client,
    protocol: activeProtocol,
    socket: activeSocket,
    disposeTransport: disposeActiveTransport,
    adoptInto: (_target, replaceTarget) => {
      const alreadyInitialized = client.initialized;
      client.detachProtocolListener();
      ownsTransport = false;
      const handedProtocol = activeProtocol;
      const handedSocket = activeSocket;
      activeSocket = null;
      replaceTarget({
        protocol: handedProtocol,
        socket: handedSocket,
        alreadyInitialized,
        disposeTransport: () => {
          (handedProtocol as IMessagePassingProtocol & { dispose?: () => void }).dispose?.();
          handedSocket?.dispose();
        },
      });
    },
  };
  CONNECTION_HANDLES.set(access, handle);
  return access;
}

export function connectViaProtocol(protocol: IMessagePassingProtocol): RemoteWebServiceAccess {
  return connectViaProtocolWithSocket(protocol, null);
}

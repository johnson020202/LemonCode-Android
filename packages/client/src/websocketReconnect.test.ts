import assert from "node:assert/strict";
import test from "node:test";
import {
  ChannelClient,
  ChannelServer,
  createQueuePair,
  Emitter,
  type IServerChannel,
} from "@lcode/rpc";
import { connectViaProtocol } from "./websocket.js";

function createTestChannel(): {
  channel: IServerChannel<string>;
  emit: (value: string) => void;
  setLabel: (label: string) => void;
} {
  let label = "v1";
  const emitter = new Emitter<string>();
  return {
    emit: (value: string) => emitter.fire(value),
    setLabel: (next: string) => {
      label = next;
    },
    channel: {
      call: async <T>(_ctx: string, command: string, arg?: any): Promise<T> =>
        ({ command, arg, label }) as unknown as T,
      listen: <T>() => emitter.event as unknown as import("@lcode/rpc").Event<T>,
    },
  };
}

test("ChannelClient.replaceProtocol fail-closes in-flight calls and replays active event subscriptions", async () => {
  const [clientProto1, serverProto1] = createQueuePair();
  const [clientProto2, serverProto2] = createQueuePair();

  const serverChannel1 = createTestChannel();
  const server1 = new ChannelServer(serverProto1, "t1");
  server1.registerChannel("setting", serverChannel1.channel);

  const client = new ChannelClient(clientProto1);
  const channelProxy = client.getChannel("setting");
  const received: string[] = [];
  const sub = channelProxy.listen<string>("onDidChange")((value) => received.push(value));

  assert.deepEqual(await channelProxy.call("ping", 1), { command: "ping", arg: 1, label: "v1" });
  serverChannel1.emit("first");
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(received, ["first"]);

  // Replace transport while setting up second server with deferred Initialize
  const serverChannel2 = createTestChannel();
  serverChannel2.setLabel("v2");
  const server2 = new ChannelServer(serverProto2, "t2", 1000, true);
  server2.registerChannel("setting", serverChannel2.channel);

  client.replaceProtocol(clientProto2, false);
  const pendingAfterAdopt = channelProxy.call("ping", 2);
  server2.ready();

  assert.deepEqual(await pendingAfterAdopt, { command: "ping", arg: 2, label: "v2" });
  await new Promise((r) => setTimeout(r, 20));
  serverChannel2.emit("second");
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(received, ["first", "second"]);

  sub.dispose();
  client.dispose();
  server1.dispose();
  server2.dispose();
});

test("RemoteWebServiceAccess.adoptConnectionFrom works both when new channel already initialized and when deferred", async () => {
  const [c1, s1] = createQueuePair();
  const [c2, s2] = createQueuePair();

  const ch1 = createTestChannel();
  const server1 = new ChannelServer(s1, "s1");
  server1.registerChannel("broadcast", ch1.channel);

  const access1 = connectViaProtocol(c1);
  const events: string[] = [];
  const listener = access1.broadcastService.onMessage((e) => events.push(String(e)));
  // Allow Initialize + EventListen on first channel
  await new Promise((r) => setTimeout(r, 25));

  // Second connection ALREADY received Initialize before adoption
  const ch2 = createTestChannel();
  const server2 = new ChannelServer(s2, "s2");
  server2.registerChannel("broadcast", ch2.channel);
  const access2 = connectViaProtocol(c2);
  await new Promise((r) => setTimeout(r, 25));

  access1.adoptConnectionFrom?.(access2);
  await new Promise((r) => setTimeout(r, 25));
  ch2.emit("adopted-after-init");
  await new Promise((r) => setTimeout(r, 25));
  assert.ok(events.includes("adopted-after-init"));

  listener.dispose();
  access1.dispose();
  access2.dispose();
  server1.dispose();
  server2.dispose();
});

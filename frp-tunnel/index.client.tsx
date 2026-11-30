import type {
  PluginButton,
  PluginButtonMenuEntry,
  PluginButtonRegistration,
  PluginClientContext,
} from "@getpaseo/plugin/client";
import { openExternalUrl } from "@getpaseo/plugin/client";
import { copyText } from "@getpaseo/plugin/client/ui";
import { FrpSettings } from "./client/settings-screen";
import type { Exposure } from "./shared/exposures";
import {
  closeExposureRpc,
  exposeRpc,
  listExposuresRpc,
  startServiceRpc,
  stopServiceRpc,
} from "./shared/rpc";

const POLL_MS = 5_000;

interface Script {
  scriptName: string;
  type?: string;
  lifecycle: string;
  port: number | null;
}
interface Workspace {
  id: string;
  scripts?: readonly Script[];
  archivingAt?: string | null;
}
interface Header {
  button: PluginButtonRegistration;
  scripts: readonly Script[];
  shown?: string;
}

const action = (onPress: () => unknown) => ({
  kind: "action" as const,
  onPress: async () => {
    await onPress();
  },
});

// Hermes' URL polyfill does not implement every getter, so avoid `new URL(...).hostname`.
const hostnameOf = (url: string) => url.replace(/^[a-z]+:\/\//i, "").replace(/[/:?#].*$/, "");

const isService = (script: Script) => script.type === "service";
const isRunning = (script: Script) => script.lifecycle === "running" && script.port !== null;

export default function contribute(client: PluginClientContext) {
  const headers = new Map<string, Header>();
  let exposures: Exposure[] = [];
  let stopped = false;

  const exposureFor = (workspaceId: string, scriptName: string) =>
    exposures.find(
      (item) =>
        item.workspaceId === workspaceId && item.scriptName === scriptName && item.url !== null,
    );

  function serviceItems(workspaceId: string, script: Script): PluginButtonMenuEntry[] {
    const { scriptName } = script;
    const ref = { workspaceId, scriptName };
    const exposure = exposureFor(workspaceId, scriptName);
    const url = exposure?.url;
    const act = (run: () => Promise<unknown>) =>
      action(async () => {
        await run();
        await poll();
      });
    const items: PluginButtonMenuEntry[] = [];
    if (url) {
      items.push(
        {
          kind: "item",
          id: `copy-${scriptName}`,
          title: `Copy public URL (${scriptName})`,
          icon: "Copy",
          behavior: action(() => copyText(url)),
        },
        {
          kind: "item",
          id: `open-${scriptName}`,
          title: `Open public URL (${scriptName})`,
          icon: "ExternalLink",
          behavior: action(() => openExternalUrl(url)),
        },
        {
          kind: "item",
          id: `close-${scriptName}`,
          title: `Stop public URL (${scriptName})`,
          icon: "CircleStop",
          behavior: act(() => client.rpc(closeExposureRpc, ref)),
        },
      );
    } else {
      items.push({
        kind: "item",
        id: `expose-${scriptName}`,
        icon: "Globe",
        title: isRunning(script)
          ? `Expose ${scriptName} via frp`
          : `Start ${scriptName} and expose via frp`,
        behavior: act(() => client.rpc(exposeRpc, { ...ref, start: true })),
      });
    }
    items.push(
      isRunning(script)
        ? {
            kind: "item",
            id: `stop-${scriptName}`,
            icon: "Square",
            title: url ? `Stop ${scriptName} and its URL` : `Stop ${scriptName}`,
            behavior: act(() => client.rpc(stopServiceRpc, ref)),
          }
        : {
            kind: "item",
            id: `start-${scriptName}`,
            icon: "Play",
            title: `Start ${scriptName}`,
            behavior: act(() => client.rpc(startServiceRpc, ref)),
          },
    );
    return items;
  }

  function menu(workspaceId: string, scripts: readonly Script[]): Partial<PluginButton> {
    const services = scripts.filter(isService);
    const items = services.flatMap((script, index) => {
      const entries = serviceItems(workspaceId, script);
      return index === 0
        ? entries
        : [{ kind: "separator" as const, id: `separator-${script.scriptName}` }, ...entries];
    });
    const urls = services.flatMap(
      (script) => exposureFor(workspaceId, script.scriptName)?.url ?? [],
    );
    const [first] = urls;
    const label = first
      ? hostnameOf(first) + (urls.length > 1 ? ` +${urls.length - 1}` : "")
      : undefined;
    return {
      visible: services.length > 0,
      // Phones list the button as a row of the workspace menu, which shows the title and no label.
      title: label ? `Public URL: ${label}` : "Public URL",
      label,
      behavior: { kind: "menu", items },
    };
  }

  function render(workspaceId: string) {
    const header = headers.get(workspaceId);
    if (!header) return;
    const view = menu(workspaceId, header.scripts);
    // Menu callbacks are recreated on each render, so compare the visible state instead.
    const key = JSON.stringify([
      view.visible,
      view.title,
      view.label,
      view.behavior?.kind === "menu" &&
        view.behavior.items.map((item) => (item.kind === "item" ? item.title : item.kind)),
    ]);
    if (header.shown === key) return;
    header.shown = key;
    header.button.update(view);
  }

  function setScripts(workspaceId: string, scripts: readonly Script[]) {
    let header = headers.get(workspaceId);
    if (!header) {
      header = {
        scripts: [],
        button: client.addHeaderButton({
          id: "frp-public-url",
          workspaceId,
          button: {
            title: "Public URL",
            icon: "Globe",
            visible: false,
            behavior: { kind: "menu", items: [] },
          },
        }),
      };
      headers.set(workspaceId, header);
    }
    header.scripts = scripts;
    render(workspaceId);
  }

  function forget(workspaceId: string) {
    headers.get(workspaceId)?.button.remove();
    headers.delete(workspaceId);
  }

  function track(workspace: Workspace) {
    if (workspace.archivingAt) return forget(workspace.id);
    // A rename or title update may carry no scripts; keep the live service list then.
    setScripts(workspace.id, workspace.scripts ?? headers.get(workspace.id)?.scripts ?? []);
  }

  async function poll() {
    try {
      exposures = (await client.rpc(listExposuresRpc, {})).exposures;
      for (const workspaceId of headers.keys()) render(workspaceId);
    } catch (error) {
      if (!stopped) console.error("frp tunnel: listing exposures failed", error);
    }
  }

  client.addSettingsScreen({
    id: "frp-tunnel",
    title: "frp tunnel",
    icon: "Network",
    Component: FrpSettings,
  });

  // A tunnel can drop on its own and plugins get no push from their server, so poll as a backstop.
  const timer = setInterval(poll, POLL_MS);
  void poll();

  const directory = client.paseo.workspaces.list({ page: { limit: 200 }, subscribe: {} });
  void directory
    .then(({ subscription }) =>
      subscription.subscribe({
        snapshot({ entries }) {
          const live = new Set(entries.map((entry) => entry.id));
          for (const id of [...headers.keys()]) if (!live.has(id)) forget(id);
          for (const entry of entries) track(entry);
        },
        update(message) {
          if (message.type !== "workspace_update") return;
          if (message.payload.kind === "upsert") track(message.payload.workspace);
          else forget(message.payload.id);
        },
      }),
    )
    .catch((error: unknown) => {
      if (!stopped) console.error("frp tunnel: workspace observation failed", error);
    });

  const events = client.paseo.observeEvents(["script_status_update"]);
  events.subscribe({
    snapshot() {},
    update(message) {
      if (message.type === "script_status_update") {
        setScripts(message.payload.workspaceId, message.payload.scripts);
        void poll();
      }
    },
    error(error) {
      if (!stopped) console.error("frp tunnel: service observation failed", error);
    },
  });
  events.ready.catch(() => undefined);

  return async () => {
    stopped = true;
    clearInterval(timer);
    for (const id of [...headers.keys()]) forget(id);
    await events.release();
    await directory.then(
      ({ subscription }) => subscription.release(),
      () => undefined,
    );
  };
}

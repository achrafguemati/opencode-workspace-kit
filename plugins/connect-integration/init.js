const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const COMMAND_ID = "connect-integration.connect";

module.exports = plugin.defineWindow((ctx) => {
  const Commands = ctx.GetService("Commands");
  const Layout = ctx.GetService("Layout");

  function openSettings() {
    if (!Layout || typeof Layout.OpenSettings !== "function") return false;
    try {
      Layout.OpenSettings("providers");
      return true;
    } catch (_) {}
    try {
      Layout.OpenSettings();
      return true;
    } catch (_) {}
    return false;
  }

  function openConnect() {
    try {
      if (Commands && typeof Commands.Run === "function" && Commands.Run("provider.connect")) {
        return true;
      }
    } catch (_) {}
    return openSettings();
  }

  ctx.AddCommand({
    id: "connect",
    title: "Connect an integration",
    description: "Open the provider and integration connect dialog",
    keywords: "connect provider integration api key add provider models",
    section: "general",
    bind: "mod+alt+c",
    run() {
      return openConnect();
    },
  });

  ctx.AddSlot({
    id: "connect-toolbar",
    at: "composer.toolbar",
    order: 90,
    render: () =>
      ui.iconButton({
        icon: "plus",
        label: "Connect an integration",
        help: "Connect an integration",
        keybind: COMMAND_ID,
        variant: "ghost",
        size: "normal",
        onPress: () => {
          openConnect();
        },
      }),
  });
});

import React from "react";
import { MenuBarView } from "./views/MenuBarView";
import { MenuBarPopupView } from "./views/MenuBarPopupView";
import { DockView } from "./views/DockView";
import { SpotlightView } from "./views/SpotlightView";
import { ControlCenterView } from "./views/ControlCenterView";
import { StudioView } from "./views/StudioView";
import { WallpaperView } from "./views/WallpaperView";

export const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view") || "studio";

  switch (view) {
    case "menubar":
      return <MenuBarView />;
    case "menubar-menu":
      return <MenuBarPopupView />;
    case "dock":
      return <DockView />;
    case "spotlight":
      return <SpotlightView />;
    case "control-center":
      return <ControlCenterView />;
    case "wallpaper":
      return <WallpaperView />;
    case "studio":
    default:
      return <StudioView />;
  }
};

export default App;

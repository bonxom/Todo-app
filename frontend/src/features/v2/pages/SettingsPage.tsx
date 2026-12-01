import SettingsWorkspace from "@/features/settings/SettingsWorkspace";

import V2ProfileSignOut from "../components/V2ProfileSignOut";

export default function SettingsPage() {
  return (
    <SettingsWorkspace version="v2" profileFooter={<V2ProfileSignOut />} />
  );
}

import { Switch } from "@mui/material";

import Text from "../../../components/Text";
import TitleCard from "../../../components/TitleCard";
import { enableAffinity } from "../../../services/redux/modules/settings/thunk";
import { useAppDispatch } from "../../../services/redux/tools";
import { GlobalPreferences } from "../../../services/types";
import SettingLine from "../SettingLine";

interface EnableAffinityProps {
  settings: GlobalPreferences;
}

export default function EnableAffinity({ settings }: EnableAffinityProps) {
  const dispatch = useAppDispatch();

  const handleEnable = (checked: boolean) => {
    if (!settings) {
      return;
    }
    dispatch(enableAffinity(checked)).catch(console.error);
  };

  return (
    <TitleCard title="Affinity">
      <SettingLine
        left={<Text size="normal">Enable affinity feature</Text>}
        right={
          <Switch
            checked={settings.allowAffinity}
            onChange={(_, checked) => handleEnable(checked)}
          />
        }
      />
    </TitleCard>
  );
}

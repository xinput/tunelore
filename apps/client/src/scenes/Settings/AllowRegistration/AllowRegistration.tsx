import { Switch } from "@mui/material";

import Text from "../../../components/Text";
import TitleCard from "../../../components/TitleCard";
import { changeRegistrations } from "../../../services/redux/modules/settings/thunk";
import { useAppDispatch } from "../../../services/redux/tools";
import { GlobalPreferences } from "../../../services/types";
import SettingLine from "../SettingLine";

interface AllowRegistrationProps {
  settings: GlobalPreferences;
}

export default function AllowRegistration({
  settings,
}: AllowRegistrationProps) {
  const dispatch = useAppDispatch();

  const allowRegistration = (checked: boolean) => {
    if (!settings) {
      return;
    }
    dispatch(changeRegistrations(checked));
  };

  return (
    <TitleCard title="Allow registrations">
      <SettingLine
        left={<Text size="normal">Allow new registrations</Text>}
        right={
          <Switch
            checked={settings.allowRegistrations}
            onChange={(_, checked) => allowRegistration(checked)}
          />
        }
      />
    </TitleCard>
  );
}

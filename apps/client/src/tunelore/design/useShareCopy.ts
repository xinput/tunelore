import { useSelector } from "react-redux";

import { useShareLink } from "../../services/hooks/hooks";
import { alertMessage } from "../../services/redux/modules/message/reducer";
import { selectUser } from "../../services/redux/modules/user/selector";
import { useAppDispatch } from "../../services/redux/tools";

/** The "Share this page" link and the alert shown after copying it. */
export function useShareCopy(): { toCopy: string; onCopy: () => void } {
  const dispatch = useAppDispatch();
  const user = useSelector(selectUser);
  const toCopy = useShareLink() ?? "";

  const onCopy = () => {
    if (!user?.publicToken) {
      dispatch(
        alertMessage({
          level: "error",
          message:
            "No public token generated, go to the settings page to generate one",
        }),
      );
      return;
    }
    dispatch(
      alertMessage({
        level: "info",
        message: "Copied current page to clipboard with public token",
      }),
    );
  };

  return { toCopy, onCopy };
}

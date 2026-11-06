import { useSelector } from "react-redux";

import { selectAffinityEnabled } from "../../../services/redux/modules/settings/selector";
import { buildLinks } from "../../../tunelore/design/navLinks";

export function useLinks() {
  const affinityEnabled = useSelector(selectAffinityEnabled);
  return buildLinks(affinityEnabled);
}

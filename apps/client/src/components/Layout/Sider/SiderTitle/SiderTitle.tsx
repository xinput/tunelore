import { useContext, useEffect } from "react";
import { Link } from "react-router-dom";
import { getVersion } from "../../../../services/redux/modules/settings/thunk";
import { useAppDispatch } from "../../../../services/redux/tools";
import Emblem from "../../../../tunelore/design/Emblem";
import Wordmark from "../../../../tunelore/design/Wordmark";
import { LayoutContext } from "../../LayoutContext";
import s from "./index.module.css";

export default function UpdateChecker() {
  const layoutContext = useContext(LayoutContext);
  const dispatch = useAppDispatch();

  useEffect(() => {
    dispatch(getVersion());
  }, [dispatch]);

  return (
    <div className={s.root}>
      <Link to="/" onClick={layoutContext.closeDrawer} className={s.brand}>
        <Emblem size={34} />
        <Wordmark height={19} />
      </Link>
    </div>
  );
}

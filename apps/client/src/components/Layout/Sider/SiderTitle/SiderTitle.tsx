import { useContext } from "react";
import { Link } from "react-router-dom";

import Emblem from "../../../../tunelore/design/Emblem";
import Wordmark from "../../../../tunelore/design/Wordmark";
import { LayoutContext } from "../../LayoutContext";

import s from "./index.module.css";

export default function UpdateChecker() {
  const layoutContext = useContext(LayoutContext);
  return (
    <div className={s.root}>
      <Link to="/" onClick={layoutContext.closeDrawer} className={s.brand}>
        <Emblem size={34} />
        <Wordmark height={19} />
      </Link>
    </div>
  );
}

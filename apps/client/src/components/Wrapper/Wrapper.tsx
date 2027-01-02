import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useSearchParams } from "react-router-dom";

import { queryToIntervalDetail } from "../../services/intervals";
import { startLoad } from "../../services/loads";
import { getAccounts } from "../../services/redux/modules/admin/thunk";
import { getSettings } from "../../services/redux/modules/settings/thunk";
import {
  setDataInterval,
  setPublicToken,
} from "../../services/redux/modules/user/reducer";
import {
  selectPublicToken,
  selectUser,
} from "../../services/redux/modules/user/selector";
import { checkLogged } from "../../services/redux/modules/user/thunk";
import { intervalDetailToRedux } from "../../services/redux/modules/user/utils";
import { useAppDispatch } from "../../services/redux/tools";
import { useFreshPresets } from "../../tunelore/useFreshPresets";

const GLOBAL_PREFIX = "g";

export default function Wrapper() {
  const dispatch = useAppDispatch();
  const user = useSelector(selectUser);
  const publicToken = useSelector(selectPublicToken);
  const [query, setQuery] = useSearchParams();

  const urlToken = query.get("token");
  /** Bumped to ask for the accounts again after a failure. */
  const [accountsAttempt, setAccountsAttempt] = useState(0);

  useFreshPresets();

  useEffect(() => {
    dispatch(
      setDataInterval(
        intervalDetailToRedux(queryToIntervalDetail(query, GLOBAL_PREFIX)),
      ),
    );
    const fieldsToDelete = [
      "token",
      `${GLOBAL_PREFIX}type`,
      `${GLOBAL_PREFIX}start`,
      `${GLOBAL_PREFIX}end`,
      `${GLOBAL_PREFIX}name`,
    ];
    // Navigating drops the #fragment (Tunelore /concerts/new#ca=), so only
    // rewrite the URL when there is something to remove
    if (fieldsToDelete.some((field) => query.has(field))) {
      fieldsToDelete.forEach((field) => query.delete(field));
      setQuery(query);
    }
    // Only set the interval on the first render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  useEffect(() => {
    async function init() {
      await dispatch(setPublicToken(urlToken));
      // Settings first: once checkLogged finds no user, the login page may
      // leave for Spotify and abort a settings request still in flight.
      await dispatch(getSettings());
      await dispatch(checkLogged());
    }
    if (!publicToken) {
      init().catch(console.error);
    }
  }, [dispatch, publicToken, urlToken]);

  useEffect(() => {
    if (!user) return;
    // No page shows without the accounts (PrivateRoute)
    const load = startLoad(() => setAccountsAttempt((a) => a + 1));
    dispatch(getAccounts())
      .then((result) =>
        getAccounts.fulfilled.match(result) ? load.done() : load.fail(),
      )
      .catch(console.error);
    return load.done;
  }, [dispatch, user, accountsAttempt]);

  return null;
}

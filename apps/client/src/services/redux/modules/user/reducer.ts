import { createAction, createReducer } from "@reduxjs/toolkit";

import { api } from "../../../apis/api";
import { presetIntervals } from "../../../intervals";
import {
  changeUsername,
  checkLogged,
  deletePublicToken,
  generateNewPublicToken,
  setDarkMode,
} from "./thunk";
import { ReduxIntervalDetail, User } from "./types";
import { intervalDetailToRedux } from "./utils";

interface UserReducer {
  loaded: boolean;
  user: User | null;
  intervalDetail: ReduxIntervalDetail;
  publicToken: string | null;
}

const initialState: UserReducer = {
  loaded: false,
  user: null,
  intervalDetail: intervalDetailToRedux(presetIntervals[0]),
  publicToken: null,
};

export const logout = createAction("@user/logout");
export const setDataInterval =
  createAction<ReduxIntervalDetail>("@user/set-interval");
/** Compute the dates of the selected period again, as of now. */
export const refreshIntervals = createAction("@user/refresh-intervals");
export const setPublicToken = createAction<string | null>(
  "@user/set-public-token",
);
export default createReducer(initialState, (builder) => {
  builder.addCase(logout, (state) => {
    state.user = null;
    state.publicToken = null;
    api.publicToken = null;
  });

  builder.addCase(setPublicToken, (state, { payload }) => {
    state.publicToken = payload;
    api.publicToken = payload;
  });

  builder.addCase(checkLogged.fulfilled, (state, { payload }) => {
    state.user = payload;
    state.loaded = true;
    if (state.user) {
      state.user.isGuest = !!api.publicToken;
    }
  });

  builder.addCase(changeUsername.fulfilled, (state, { meta: { arg } }) => {
    if (state.user) {
      state.user.username = arg;
    }
  });

  builder.addCase(generateNewPublicToken.fulfilled, (state, { payload }) => {
    if (!state.user) {
      return;
    }
    state.user.publicToken = payload;
  });

  builder.addCase(deletePublicToken.fulfilled, (state) => {
    if (!state.user) {
      return;
    }
    state.user.publicToken = null;
  });

  builder.addCase(setDataInterval, (state, { payload }) => {
    state.intervalDetail = payload;
  });

  builder.addCase(refreshIntervals, (state) => {
    // A new object: the selectors compute presets when it changes
    state.intervalDetail = { ...state.intervalDetail };
  });

  builder.addCase(setDarkMode.pending, (state, { meta: { arg } }) => {
    if (!state.user) {
      return;
    }
    state.user.settings.darkMode = arg;
  });
});

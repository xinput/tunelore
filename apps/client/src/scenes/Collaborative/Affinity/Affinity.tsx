import { Button, ToggleButton, ToggleButtonGroup } from "@mui/material";
import clsx from "clsx";
import { useState } from "react";
import { useSelector } from "react-redux";

import Header from "../../../components/Header";
import { IntervalSelector } from "../../../components/IntervalSelector";
import { ITooltip } from "../../../components/iTooltip/iTooltip";
import { useNavigateAndSearch } from "../../../services/hooks/hooks";
import {
  detailIntervalToQuery,
  IntervalDetail,
  presetIntervals,
} from "../../../services/intervals";
import { AdminAccount } from "../../../services/redux/modules/admin/reducer";
import { selectAccounts } from "../../../services/redux/modules/admin/selector";
import { selectUser } from "../../../services/redux/modules/user/selector";
import { CollaborativeMode } from "../../../services/types";
import AffinityPlaylistsCard from "../../../tunelore/affinityPlaylists/AffinityPlaylistsCard";
import Avatar from "../../../tunelore/design/Avatar";
import { AFFINITY_PREFIX } from "./types";

import s from "./index.module.css";

export default function Affinity() {
  const navigate = useNavigateAndSearch();
  const user = useSelector(selectUser);
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState(CollaborativeMode.MINIMA);
  const [statType, setStatType] = useState("songs");
  const [dataInterval, setDataInterval] = useState<IntervalDetail>(
    presetIntervals[1],
  );
  const accounts = useSelector(selectAccounts);

  const add = (account: AdminAccount) => {
    const newSet = new Set(ids);
    if (newSet.has(account.id)) {
      newSet.delete(account.id);
    } else {
      newSet.add(account.id);
    }
    setIds(newSet);
  };

  const compute = () => {
    navigate(`/collaborative/top/${statType}/${mode}`, {
      ids: Array.from(ids).join(","),
      ...detailIntervalToQuery(dataInterval, AFFINITY_PREFIX),
    });
  };

  const content = (
    <div>
      <p>
        The affinity represents the probability the user like the same songs.
        The affinity feature comes with two <strong>modes</strong>:
      </p>
      <ul>
        <li>
          <strong>Average</strong>: bases the ranking on the average of the
          proportion each people listening to a specific element. If A listens
          to a song 50% of his time, B 25% and C 0%, the average will be 25%,
          thus ranking higher than A 12%, B 12% and C 12%.
        </li>
        <li>
          <strong>In common</strong>: bases the ranking on the minimal
          proportion of each people listening to a specific element. If A
          listens to a song 50% of his time, B 25% and C 0%, the result will be
          0%, thus ranking lower than A 100% B 5% and C 1%.
        </li>
      </ul>
      <p>
        Average can mean that the top songs will satisfy a lot some people while
        “In common” means that the top songs will be known by everyone but not
        enjoyed as much for everyone.
      </p>
    </div>
  );

  return (
    <div className={s.root}>
      <Header
        hideInterval
        pageTitle="Affinity"
        title={
          <div className={s.title}>
            Affinity <ITooltip content={content} />
          </div>
        }
        subtitle="Compare your taste with other people on this server"
      />
      <div className={s.content}>
        <div className={s.card}>
          <section className={s.block}>
            <h2 className={s.section}>With</h2>
            <div className={s.people} role="group" aria-label="People">
              {accounts.map((account) => {
                const self = account.id === user?._id;
                const on = self || ids.has(account.id);
                return (
                  <button
                    type="button"
                    key={account.id}
                    className={clsx(s.person, on && s.personOn)}
                    aria-pressed={on}
                    disabled={self}
                    onClick={() => add(account)}>
                    <Avatar
                      className={s.avatar}
                      url={account.avatarUrl}
                      initials={account.username.slice(0, 2).toUpperCase()}
                    />
                    {self ? `${account.username} (you)` : account.username}
                  </button>
                );
              })}
            </div>
          </section>
          <section className={s.block}>
            <h2 className={s.section}>Show</h2>
            <ToggleButtonGroup
              className={s.segmented}
              exclusive
              fullWidth
              value={statType}
              onChange={(_, v: string | null) => v && setStatType(v)}>
              <ToggleButton value="songs">Songs</ToggleButton>
              <ToggleButton value="artists">Artists</ToggleButton>
              <ToggleButton value="albums">Albums</ToggleButton>
            </ToggleButtonGroup>
          </section>
          <section className={s.block}>
            <h2 className={s.section}>Mode</h2>
            <ToggleButtonGroup
              className={s.segmented}
              exclusive
              fullWidth
              value={mode}
              onChange={(_, v: CollaborativeMode | null) => v && setMode(v)}>
              <ToggleButton value={CollaborativeMode.AVERAGE}>
                Average
              </ToggleButton>
              <ToggleButton value={CollaborativeMode.MINIMA}>
                In common
              </ToggleButton>
            </ToggleButtonGroup>
          </section>
          <section className={s.block}>
            <h2 className={s.section}>Period</h2>
            <IntervalSelector
              forceTiny
              value={dataInterval}
              onChange={setDataInterval}
              selectType="outlined"
            />
          </section>
          <Button
            onClick={compute}
            variant="contained"
            size="large"
            disabled={ids.size === 0}>
            Calculate affinity
          </Button>
        </div>
        <AffinityPlaylistsCard />
      </div>
    </div>
  );
}

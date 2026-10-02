import { Tune } from "@mui/icons-material";
import {
  SelectProps,
  Button,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import React, { useState } from "react";
import { endOfDay, startOfDay } from "date-fns";
import { getAppropriateTimesplitFromRange } from "../../services/date";
import { useMobile } from "../../services/hooks/hooks";
import {
  allIntervals,
  getAllIndexFromIntervalDetail,
  IntervalDetail,
} from "../../services/intervals";
import Dialog from "../Dialog";
import s from "./index.module.css";
import RangePicker from "./RangePicker";
import { Range } from "./RangePicker/RangePicker";

const SHORT_LABELS: Record<string, string> = {
  "This week": "Week",
  "This month": "Month",
  "This year": "Year",
};

interface IntervalSelectorProps {
  value: IntervalDetail;
  onChange: (newDetails: IntervalDetail) => void;
  selectType?: SelectProps["variant"];
  forceTiny?: boolean;
}

export function IntervalSelector({
  value,
  onChange,
  forceTiny,
}: IntervalSelectorProps) {
  const upmd = !useMobile()[1] && !forceTiny;
  const [open, setOpen] = useState(false);
  const [customIntervalDate, setCustomIntervalDate] = useState<Range>([
    undefined,
    undefined,
  ]);

  const existingInterval = getAllIndexFromIntervalDetail(value);

  const internOnChange = (index: number) => {
    if (index === -1) {
      setOpen(true);
    } else {
      const interval = allIntervals[index];
      if (!interval) {
        return;
      }
      onChange(interval);
    }
  };

  const content = (
    <ToggleButtonGroup
      exclusive
      size="small"
      aria-label="Period"
      className={upmd ? s.segments : `${s.segments} ${s.full}`}
      value={existingInterval}
      onChange={(_, index: number | null) => {
        if (index !== null) internOnChange(index);
      }}>
      {allIntervals.map((inter, index) => (
        <ToggleButton key={inter.name} value={index}>
          {upmd ? inter.name : (SHORT_LABELS[inter.name] ?? inter.name)}
        </ToggleButton>
      ))}
      <ToggleButton
        value={-1}
        aria-label="Custom range"
        onClick={() => setOpen(true)}>
        <Tune fontSize="small" />
      </ToggleButton>
    </ToggleButtonGroup>
  );

  const goodRange = Boolean(customIntervalDate[0] && customIntervalDate[1]);

  const setCustom = () => {
    const [start, end] = customIntervalDate;
    if (!start || !end) {
      return;
    }
    onChange({
      type: "custom",
      name: "custom",
      interval: {
        start: startOfDay(start),
        end: endOfDay(end),
        timesplit: getAppropriateTimesplitFromRange(start, end),
      },
    });
    setOpen(false);
  };

  return (
    <>
      {content}
      <Dialog
        title="Custom date range"
        open={open}
        onClose={() => setOpen(false)}>
        <div className={s.dialogcontent}>
          <RangePicker
            value={customIntervalDate}
            onChange={setCustomIntervalDate}
          />
          <Button variant="contained" onClick={setCustom} disabled={!goodRange}>
            Apply
          </Button>
        </div>
      </Dialog>
    </>
  );
}

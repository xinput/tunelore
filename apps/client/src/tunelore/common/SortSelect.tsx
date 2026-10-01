import { FormControl, InputLabel, MenuItem, Select } from "@mui/material";
import { useId } from "react";

interface SortSelectProps<T extends string> {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label?: string;
}

export default function SortSelect<T extends string>({
  value,
  options,
  onChange,
  label,
}: SortSelectProps<T>) {
  const id = useId();
  return (
    <FormControl size="small" sx={{ minWidth: 140 }}>
      {label && <InputLabel id={id}>{label}</InputLabel>}
      <Select
        labelId={label ? id : undefined}
        label={label}
        value={value}
        onChange={(ev) => onChange(ev.target.value as T)}>
        {options.map((o) => (
          <MenuItem key={o.value} value={o.value}>
            {o.label}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}

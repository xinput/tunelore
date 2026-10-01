import { MenuItem, Select } from "@mui/material";

interface SortSelectProps<T extends string> {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}

export default function SortSelect<T extends string>({
  value,
  options,
  onChange,
}: SortSelectProps<T>) {
  return (
    <Select
      size="small"
      value={value}
      onChange={(ev) => onChange(ev.target.value as T)}>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </Select>
  );
}

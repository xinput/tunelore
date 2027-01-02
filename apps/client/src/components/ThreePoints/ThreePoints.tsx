import { MoreHoriz, MoreVert } from "@mui/icons-material";
import { IconButton, Menu, MenuItem } from "@mui/material";
import clsx from "clsx";
import { useRef } from "react";

import { useBooleanState } from "../../services/hooks/hooks";

import s from "./index.module.css";

export interface ThreePointItem {
  label: string;
  onClick: () => void;
  style?: "normal" | "destructive";
  disabled?: boolean;
}

interface ThreePointsProps {
  items: ThreePointItem[];
  horizontal?: boolean;
}

export default function ThreePoints({ items, horizontal }: ThreePointsProps) {
  const [isOpen, open, close] = useBooleanState();
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <IconButton
        size="small"
        ref={buttonRef}
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={open}>
        {horizontal ? (
          <MoreHoriz fontSize="small" />
        ) : (
          <MoreVert fontSize="small" />
        )}
      </IconButton>
      <Menu open={isOpen} onClose={close} anchorEl={() => buttonRef.current}>
        {items.map((item) => (
          <MenuItem
            key={item.label}
            disabled={item.disabled}
            className={clsx(item.style === "destructive" && s.destructive)}
            onClick={() => {
              close();
              item.onClick();
            }}>
            {item.label}
          </MenuItem>
        ))}
        {items.length === 0 && (
          <MenuItem disabled>No action available</MenuItem>
        )}
      </Menu>
    </>
  );
}

import { Button } from "@mui/material";
import { Link } from "react-router-dom";

import Text from "../../../components/Text";
import { usePageTitle } from "../../../tunelore/design/usePageTitle";

import s from "../index.module.css";

export default function NotFound() {
  usePageTitle("Page not found");
  return (
    <div className={s.root}>
      <Text element="h1" size="pagetitle">
        Page not found
      </Text>
      <Text className={s.explain} size="normal">
        There is nothing at this address.
      </Text>
      <Button className={s.action} variant="contained" component={Link} to="/">
        Go to Home
      </Button>
    </div>
  );
}

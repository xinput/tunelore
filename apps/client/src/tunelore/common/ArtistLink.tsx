import { Link } from "react-router-dom";

import Text from "../../components/Text";

import s from "../../components/InlineArtist/index.module.css";

interface ArtistLinkProps {
  id: string | null;
  name: string;
}

export default function ArtistLink({ id, name }: ArtistLinkProps) {
  if (!id) {
    return (
      <Text size="normal" noStyle>
        {name}
      </Text>
    );
  }
  return (
    <Link to={`/artist/${id}`} className={s.root}>
      {name}
    </Link>
  );
}

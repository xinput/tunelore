import type { CSSProperties, Ref } from "react";
import { useEffect, useRef } from "react";

import type { Artwork } from "./artwork";
import { BG_HEIGHT, BG_WIDTH, COVER_PIXELS } from "./artwork";
import { FALLBACK_PALETTE } from "./palette";
import { artistLine, splitTitle, titleSize } from "./song";

import s from "./index.module.css";

interface SongCardProps {
  ref?: Ref<HTMLDivElement>;
  name: string;
  artists: string[];
  album: string;
  year: string;
  coverUrl: string | null;
  /** Null while loading or when the cover could not be read. */
  artwork: Artwork | null;
  onCoverLoad: () => void;
  style?: CSSProperties;
}

/** The 360×640 share card; the export renders exactly this node. */
export default function SongCard({
  ref,
  name,
  artists,
  album,
  year,
  coverUrl,
  artwork,
  onCoverLoad,
  style,
}: SongCardProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const coverCanvas = useRef<HTMLCanvasElement>(null);
  const { title, featured } = splitTitle(name);
  const palette = artwork?.palette ?? FALLBACK_PALETTE;

  useEffect(() => {
    if (!artwork) return;
    canvas.current?.getContext("2d")?.putImageData(artwork.background, 0, 0);
    coverCanvas.current?.getContext("2d")?.putImageData(artwork.cover, 0, 0);
  }, [artwork]);

  return (
    <div
      ref={ref}
      className={s.card}
      role="img"
      aria-label={`${title} by ${artistLine(artists, featured)}`}
      style={
        {
          ...style,
          "--sc-base": palette.base,
          "--sc-title": palette.title,
          "--sc-accent": palette.accent,
          "--sc-glow": palette.glow,
        } as CSSProperties
      }>
      <canvas
        ref={canvas}
        className={s.bg}
        width={BG_WIDTH}
        height={BG_HEIGHT}
      />
      <div className={s.shade} />
      <div className={s.content}>
        <div className={s.spacer} />
        <div className={artwork ? s.cover : `${s.cover} ${s.coverCss}`}>
          {artwork ? (
            <canvas
              ref={coverCanvas}
              className={s.coverArt}
              width={COVER_PIXELS}
              height={COVER_PIXELS}
            />
          ) : coverUrl ? (
            <img
              src={coverUrl}
              alt=""
              crossOrigin="anonymous"
              onLoad={onCoverLoad}
              onError={onCoverLoad}
            />
          ) : (
            <div className={s.coverEmpty} />
          )}
        </div>
        <div className={s.text}>
          <div className={s.title} style={{ fontSize: titleSize(title) }}>
            {title}
          </div>
          <div className={s.artist}>{artistLine(artists, featured)}</div>
          <div className={s.album}>
            {album}
            {year && ` · ${year}`}
          </div>
        </div>
        <div className={s.spacer} />
        <div className={s.brand}>
          <span className={s.bars} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Tunelore
        </div>
      </div>
    </div>
  );
}

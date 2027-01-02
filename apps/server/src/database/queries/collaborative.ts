import mongoose from "mongoose";

import { InfosModel } from "../Models";
import {
  basicMatchUsers,
  lightAlbumLookupPipeline,
  lightArtistLookupPipeline,
  lightTrackLookupPipeline,
} from "./statsTools";

function fromPairs<K extends string, V>(pairs: [K, V][]) {
  return pairs.reduce<Record<K, V>>(
    (acc, [key, value]) => {
      acc[key] = value;
      return acc;
    },
    {} as Record<K, V>,
  );
}

export enum CollaborativeMode {
  AVERAGE = "average",
  MINIMA = "minima",
}

/**
 * Stages that rank the groups of `countPerUser` by each user's share of their
 * own plays. The totals are counted apart: collecting every play in one group
 * to add them up fails at 100 MB on a long history.
 */
const rankByShare = (
  users: string[],
  totals: Map<string, number>,
  mode: CollaborativeMode,
  limit: number,
) => [
  {
    $addFields: fromPairs(
      users.map((user) => [
        `percent_${user}`,
        // A user without plays has no share, instead of a division by zero
        { $divide: [`$${user}`, totals.get(user) || 1] },
      ]),
    ),
  },
  {
    $addFields: {
      average_percents: {
        $divide: [
          { $sum: users.map((user) => `$percent_${user}`) },
          users.length,
        ],
      },
      minima: { $min: users.map((user) => `$percent_${user}`) },
    },
  },
  {
    $sort: {
      [mode === CollaborativeMode.AVERAGE ? "average_percents" : "minima"]:
        -1 as const,
    },
  },
  { $limit: limit },
];

/** Plays per track, with one count field per user. */
const countPerUser = (users: string[], start: Date, end: Date) => [
  { $match: basicMatchUsers(users, start, end) },
  {
    $group: {
      _id: "$id",
      ...fromPairs(
        users.map((user) => [
          user,
          {
            $sum: {
              $cond: [
                { $eq: ["$owner", new mongoose.Types.ObjectId(user)] },
                1,
                0,
              ],
            },
          },
        ]),
      ),
    },
  },
];

/** Adds the tracks' counts up by another field, such as the album. */
const regroup = (users: string[], by: string) => ({
  $group: {
    _id: by,
    ...fromPairs(users.map((user) => [user, { $sum: `$${user}` }])),
  },
});

async function totalPlays(users: string[], start: Date, end: Date) {
  const rows = await InfosModel.aggregate<{
    _id: mongoose.Types.ObjectId;
    plays: number;
  }>([
    { $match: basicMatchUsers(users, start, end) },
    { $group: { _id: "$owner", plays: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id.toString(), r.plays]));
}

export const getCollaborativeBestSongs = async (
  users: string[],
  start: Date,
  end: Date,
  mode: CollaborativeMode,
  limit: number,
) =>
  InfosModel.aggregate([
    ...countPerUser(users, start, end),
    ...rankByShare(users, await totalPlays(users, start, end), mode, limit),
    { $lookup: lightTrackLookupPipeline("_id") },
    { $unwind: "$track" },
    { $lookup: lightAlbumLookupPipeline() },
    { $unwind: "$album" },
    { $lookup: lightArtistLookupPipeline() },
    { $unwind: "$artist" },
  ]);

export const getCollaborativeBestAlbums = async (
  users: string[],
  start: Date,
  end: Date,
  mode: CollaborativeMode,
  limit = 50,
) =>
  InfosModel.aggregate([
    ...countPerUser(users, start, end),
    { $lookup: lightTrackLookupPipeline("_id") },
    { $unwind: "$track" },
    regroup(users, "$track.album"),
    ...rankByShare(users, await totalPlays(users, start, end), mode, limit),
    { $lookup: lightAlbumLookupPipeline("_id") },
    { $unwind: "$album" },
    { $lookup: lightArtistLookupPipeline("album.artists") },
    { $unwind: "$artist" },
  ]);

export const getCollaborativeBestArtists = async (
  users: string[],
  start: Date,
  end: Date,
  mode: CollaborativeMode,
  limit = 50,
) =>
  InfosModel.aggregate([
    ...countPerUser(users, start, end),
    { $lookup: lightTrackLookupPipeline("_id") },
    { $unwind: "$track" },
    { $addFields: { "track.artist": { $first: "$track.artists" } } },
    regroup(users, "$track.artist"),
    ...rankByShare(users, await totalPlays(users, start, end), mode, limit),
    { $lookup: lightArtistLookupPipeline("_id", false) },
    { $unwind: "$artist" },
  ]);

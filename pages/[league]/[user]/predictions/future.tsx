import redirect from "#/Modules/league";
import { leagueSettings } from "#/types/database";
import { GetServerSideProps } from "next";
import HistoricalView from ".";
import { predictions } from "#/components/Prediction";
import db from "#database";
import { get_predictions, get_winner_predictions } from "#Modules/predictions";
import type { WinnerPredictionView } from "#Modules/predictions";

export default function Home(props: {
  user: number;
  predictions: predictions[];
  username: string;
  latestMatchday: number;
  leagueSettings: leagueSettings;
  currentMatchday: number;
  winnerPredictions?: WinnerPredictionView;
}) {
  return <HistoricalView {...props} />;
}

export const getServerSideProps: GetServerSideProps = async (ctx) => {
  const user = parseInt(String(ctx.params?.user));
  const league = parseInt(String(ctx.params?.league));
  const [predictions, winnerPredictions, username, latestMatchday] =
    await Promise.all([
      // Gets the latest predictions for the user
      get_predictions(user, league, undefined, -1),
      get_winner_predictions(user, league),
      // Gets the username of the user
      db
        .selectFrom("users")
        .select("username")
        .where("id", "=", user)
        .executeTakeFirst()
        .then((e) => (e ? e.username : "")),
      // Gets the latest matchday in that league
      db
        .selectFrom("points")
        .select("matchday")
        .where("leagueID", "=", league)
        .where("user", "=", user)
        .where("time", "is not", null)
        .orderBy("matchday", "desc")
        .executeTakeFirst()
        .then((e) => (e ? e.matchday : 0)),
    ]);
  // Checks if the user exists
  if (username === "") {
    return {
      notFound: true,
    };
  }
  if (winnerPredictions.winnerScope === "overall") {
    const settings = await db
      .selectFrom("leagueSettings")
      .select("predictionType")
      .where("leagueID", "=", league)
      .executeTakeFirst();
    if (settings?.predictionType === "winner") {
      return {
        redirect: {
          destination: `/${league}/${user}/predictions`,
          permanent: false,
        },
      };
    }
  }
  return await redirect(ctx, {
    user,
    predictions,
    winnerPredictions,
    username,
    latestMatchday,
    currentMatchday: -1,
  });
};

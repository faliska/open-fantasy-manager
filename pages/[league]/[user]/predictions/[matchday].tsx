import db from "#database";
import redirect from "#/Modules/league";
import { leagueSettings } from "#/types/database";
import { GetServerSideProps } from "next";
import HistoricalView from ".";
import { predictions } from "#/components/Prediction";
import { get_predictions, get_winner_predictions } from "#Modules/predictions";
import type { WinnerPredictionView } from "#Modules/predictions";
import { getRankingPredictions } from "#Modules/rankingPredictionView";
import type { RankingPredictionView } from "#Modules/rankingPredictionView";

export default function Home(props: {
  user: number;
  predictions: predictions[];
  username: string;
  latestMatchday: number;
  leagueSettings: leagueSettings;
  currentMatchday: number;
  winnerPredictions?: WinnerPredictionView;
  rankingPredictions?: RankingPredictionView | null;
}) {
  return <HistoricalView {...props} />;
}

export const getServerSideProps: GetServerSideProps = async (ctx) => {
  const user = parseInt(String(ctx.params?.user));
  const league = parseInt(String(ctx.params?.league));
  const currentMatchday = parseInt(String(ctx.params?.matchday));
  const [
    predictions,
    winnerPredictions,
    rankingPredictions,
    username,
    latestMatchday,
  ] = await Promise.all([
    // Gets the latest predictions for the user
    get_predictions(user, league, undefined, currentMatchday),
    get_winner_predictions(user, league, currentMatchday),
    getRankingPredictions(user, league, currentMatchday),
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
  if (currentMatchday > latestMatchday) {
    return {
      redirect: {
        destination: `/${league}/${user}/predictions/`,
        permanent: false,
      },
    };
  }
  // Checks if the user exists
  if (username === "") {
    return {
      notFound: true,
    };
  }
  if (
    winnerPredictions.winnerScope === "overall" ||
    rankingPredictions?.scope === "overall"
  ) {
    const settings = await db
      .selectFrom("leagueSettings")
      .select("predictionType")
      .where("leagueID", "=", league)
      .executeTakeFirst();
    if (
      (settings?.predictionType === "winner" &&
        winnerPredictions.winnerScope === "overall") ||
      (settings?.predictionType === "ranking" &&
        rankingPredictions?.scope === "overall")
    ) {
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
    rankingPredictions,
    username,
    latestMatchday,
    currentMatchday,
  });
};

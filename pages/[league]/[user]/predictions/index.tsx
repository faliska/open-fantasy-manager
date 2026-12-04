import db from "#/Modules/database";
import redirect from "#/Modules/league";
import Menu from "../../../../components/Menu";
import { leagueSettings } from "#/types/database";
import { GetServerSideProps } from "next";
import Head from "next/head";
import { TranslateContext } from "#/Modules/context";
import { useContext } from "react";
import {
  Alert,
  AlertTitle,
  FormLabel,
  Grid,
  Pagination,
  PaginationItem,
} from "@mui/material";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import { checkUpdate } from "#/scripts/checkUpdate";
import { Game, predictions } from "#/components/Prediction";
import WinnerPrediction from "#/components/WinnerPrediction";
import { get_predictions, get_winner_predictions } from "#Modules/predictions";
import type { WinnerPredictionView } from "#Modules/predictions";
import { parsePredictionType } from "#Modules/predictionTypes";

export default function HistoricalView({
  user,
  predictions,
  username,
  latestMatchday,
  leagueSettings,
  currentMatchday,
  winnerPredictions,
}: {
  user: number;
  predictions: predictions[];
  username: string;
  latestMatchday: number;
  leagueSettings: leagueSettings;
  currentMatchday: number;
  winnerPredictions?: WinnerPredictionView;
}) {
  const t = useContext(TranslateContext);
  const router = useRouter();
  const { leagueName, leagueID, archived, predictionsEnabled } = leagueSettings;
  const session = useSession();
  const current_userid = session.data?.user?.id;
  const isWinner =
    parsePredictionType(leagueSettings.predictionType) === "winner";
  const winnerEvents =
    winnerPredictions?.events.filter(
      (event) =>
        currentMatchday > 0 || event.future === (currentMatchday === -1),
    ) ?? [];
  if (!predictionsEnabled) {
    return (
      <>
        <Head>
          <title>
            {t("Predictions for {leagueName}", {
              leagueName,
            })}
          </title>
        </Head>
        <Menu league={leagueID} />
        <h1>
          {t("Predictions for {leagueName}", {
            leagueName,
          })}
        </h1>
        <Alert severity={"warning"} className="notification">
          <AlertTitle>{t("Predictions are Disabled")}</AlertTitle>
          <p>{t("Predictions must be enabled in the league to use this. ")}</p>
        </Alert>
      </>
    );
  }
  let title_text = t("{username}'s predictions {matchday} from {leagueName}", {
    username,
    matchday:
      currentMatchday === 0
        ? ""
        : t("on matchday {currentMatchday}", { currentMatchday }),
    leagueName,
  });
  if (currentMatchday === -1) {
    title_text = t("{username}'s future predictions for {leagueName}", {
      username,
      leagueName,
    });
  }
  return (
    <>
      <Head>
        <title>{title_text}</title>
      </Head>
      <Menu league={leagueID} />
      <h1>{title_text}</h1>
      <Grid container spacing={2}>
        {isWinner && winnerPredictions?.winnerScope === "overall" ? (
          <Grid size={{ xl: 3, lg: 4, xs: 12 }}>
            {!leagueSettings.seasonID ? (
              <Alert severity="warning">
                {t("This league's plugin has not declared a season ID")}
              </Alert>
            ) : (
              <WinnerPrediction
                league={leagueID}
                candidates={winnerPredictions.candidates}
                pick={winnerPredictions.pick}
                actualWinners={winnerPredictions.actualWinners}
                gameStart={winnerPredictions.seasonStart}
                deadline={leagueSettings.winnerDeadline}
                readOnly={user !== current_userid || !!archived}
                overall
              />
            )}
          </Grid>
        ) : isWinner ? (
          winnerEvents.length === 0 ? (
            <Grid size={{ xs: 12 }}>
              <Alert severity="info">{t("No events available")}</Alert>
            </Grid>
          ) : (
            winnerEvents.map((event) => (
              <Grid size={{ xl: 3, lg: 4, xs: 12 }} key={event.gameStart}>
                <WinnerPrediction
                  league={leagueID}
                  candidates={event.candidates}
                  pick={event.pick}
                  actualWinners={event.actualWinners}
                  gameStart={event.gameStart}
                  deadline={leagueSettings.winnerDeadline}
                  readOnly={
                    user !== current_userid || !!archived || currentMatchday > 0
                  }
                />
              </Grid>
            ))
          )
        ) : (
          predictions.map((e) => (
            <Grid
              size={{ xl: 3, lg: 4, xs: 6 }}
              key={`${user}-${e.home_team}-${e.gameStart}`}
            >
              <Game
                league={leagueID}
                predictWinner={leagueSettings.predictWinner}
                predictDifference={leagueSettings.predictDifference}
                predictExact={leagueSettings.predictExact}
                readOnly={user !== current_userid || !!archived}
                {...e}
              />
            </Grid>
          ))
        )}
      </Grid>
      {(!isWinner || winnerPredictions?.winnerScope !== "overall") && (
        <>
          <FormLabel id="matchdayLabel">{t("Select matchday")}</FormLabel>
          <Pagination
            page={
              currentMatchday == 0
                ? latestMatchday + 1
                : currentMatchday == -1
                  ? latestMatchday + 2
                  : currentMatchday
            }
            count={latestMatchday + 2}
            onChange={(e, v) => {
              if (v === latestMatchday + 1) {
                router.push(`/${leagueID}/${user}/predictions`);
              } else if (v > latestMatchday + 1) {
                router.push(`/${leagueID}/${user}/predictions/future`);
              } else {
                router.push(`/${leagueID}/${user}/predictions/${v}`);
              }
            }}
            renderItem={(item) => {
              let page: number | string | null = item.page;
              if (item.page === null || item.page == latestMatchday + 1) {
                page = t("Latest");
              } else if (item.page === null || item.page > latestMatchday + 1) {
                page = t("Future");
              }
              return <PaginationItem {...item} page={page} />;
            }}
          ></Pagination>
        </>
      )}
    </>
  );
}
export const getServerSideProps: GetServerSideProps = async (ctx) => {
  const user = parseInt(String(ctx.params?.user));
  const league = parseInt(String(ctx.params?.league));
  const [predictions, winnerPredictions, username, latestMatchday] =
    await Promise.all([
      // Gets the latest predictions for the user
      get_predictions(user, league, checkUpdate),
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
  return await redirect(ctx, {
    user,
    predictions,
    winnerPredictions,
    username,
    latestMatchday,
    currentMatchday: 0,
  });
};

import { Alert, Grid } from "@mui/material";
import { useContext } from "react";
import { TranslateContext } from "../Modules/context";
import type { WinnerPredictionView } from "../Modules/predictions";
import { Game } from "./Prediction";
import type { predictions } from "./Prediction";
import WinnerPrediction from "./WinnerPrediction";
import RankingPrediction from "./RankingPrediction";
import type { RankingPredictionView } from "../Modules/rankingPredictionView";

export type PredictionOutcome =
  | {
      type: "score";
      games: predictions[];
      points: {
        predictWinner: number;
        predictDifference: number;
        predictExact: number;
      };
    }
  | {
      type: "winner";
      view: WinnerPredictionView | undefined;
      deadline: string;
      seasonID: string | null;
    }
  | { type: "ranking"; view?: RankingPredictionView | null; deadline?: string };

type Props = {
  league: number;
  user: number;
  readOnly: boolean;
  currentMatchday: number;
  outcome: PredictionOutcome;
};

function ScoreOutcomes({
  league,
  user,
  readOnly,
  outcome,
}: Props & {
  outcome: Extract<PredictionOutcome, { type: "score" }>;
}) {
  return outcome.games.map((game) => (
    <Grid
      size={{ xl: 3, lg: 4, xs: 6 }}
      key={`${user}-${game.home_team}-${game.gameStart}`}
    >
      <Game league={league} readOnly={readOnly} {...outcome.points} {...game} />
    </Grid>
  ));
}

function WinnerOutcomes({
  league,
  readOnly,
  currentMatchday,
  outcome,
}: Props & {
  outcome: Extract<PredictionOutcome, { type: "winner" }>;
}) {
  const t = useContext(TranslateContext);
  const { view, deadline, seasonID } = outcome;
  if (view?.winnerScope === "overall") {
    return (
      <Grid size={{ xl: 3, lg: 4, xs: 12 }}>
        {!seasonID ? (
          <Alert severity="warning">
            {t("This league's plugin has not declared a season ID")}
          </Alert>
        ) : (
          <WinnerPrediction
            league={league}
            candidates={view.candidates}
            pick={view.pick}
            actualWinners={view.actualWinners}
            gameStart={view.seasonStart}
            deadline={deadline}
            readOnly={readOnly}
            overall
          />
        )}
      </Grid>
    );
  }
  const events =
    view?.events.filter(
      (event) =>
        currentMatchday > 0 || event.future === (currentMatchday === -1),
    ) ?? [];
  if (events.length === 0) {
    return (
      <Grid size={{ xs: 12 }}>
        <Alert severity="info">{t("No events available")}</Alert>
      </Grid>
    );
  }
  return events.map((event) => (
    <Grid size={{ xl: 3, lg: 4, xs: 12 }} key={event.gameStart}>
      <WinnerPrediction
        league={league}
        candidates={event.candidates}
        pick={event.pick}
        actualWinners={event.actualWinners}
        gameStart={event.gameStart}
        deadline={deadline}
        readOnly={readOnly || currentMatchday > 0}
      />
    </Grid>
  ));
}

export default function PredictionOutcomes(props: Props) {
  const t = useContext(TranslateContext);
  const outcome = props.outcome;
  switch (outcome.type) {
    case "score":
      return <ScoreOutcomes {...props} outcome={outcome} />;
    case "winner":
      return <WinnerOutcomes {...props} outcome={outcome} />;
    case "ranking":
      if (outcome.view) {
        const view = outcome.view;
        if (view.scope === "overall" && !view.seasonID) {
          return (
            <Grid size={{ xs: 12 }}>
              <Alert severity="warning">
                {t("This league's plugin has not declared a season ID")}
              </Alert>
            </Grid>
          );
        }
        const events = view.events.filter(
          (event) =>
            view.scope === "overall" ||
            props.currentMatchday > 0 ||
            event.future === (props.currentMatchday === -1),
        );
        if (!events.length) {
          return (
            <Grid size={{ xs: 12 }}>
              <Alert severity="info">{t("No events available")}</Alert>
            </Grid>
          );
        }
        return events.map((event) => (
          <Grid
            size={{ xl: 3, lg: 4, xs: 12 }}
            key={`${event.seasonID}-${event.gameStart}`}
          >
            <RankingPrediction
              league={props.league}
              event={event}
              size={view.size}
              deadline={outcome.deadline ?? "start"}
              readOnly={props.readOnly || props.currentMatchday > 0}
              overall={view.scope === "overall"}
              seasonStart={view.seasonStart}
            />
          </Grid>
        ));
      }
      return (
        <Grid size={{ xs: 12 }}>
          <Alert severity="info">
            {t("This league's prediction type does not support this yet. ")}
          </Alert>
        </Grid>
      );
  }
}

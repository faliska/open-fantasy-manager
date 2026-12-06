import {
  Alert,
  Button,
  MenuItem,
  Paper,
  TextField,
  Typography,
} from "@mui/material";
import { useContext, useEffect, useState } from "react";
import { NotifyContext, TranslateContext } from "../Modules/context";
import type { RankingEventView } from "../Modules/rankingPredictionView";

export default function RankingPrediction({
  league,
  event,
  size,
  deadline,
  readOnly,
  overall,
  seasonStart,
}: {
  league: number;
  event: RankingEventView;
  size: number;
  deadline: string;
  readOnly: boolean;
  overall: boolean;
  seasonStart: number | null;
}) {
  const t = useContext(TranslateContext);
  const notify = useContext(NotifyContext);
  const [selected, setSelected] = useState<string[]>(event.picks);
  const [saved, setSaved] = useState<string[]>(event.picks);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 10000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setSelected(event.picks);
    setSaved(event.picks);
  }, [event.picks]);
  const start = overall ? seasonStart : event.gameStart;
  const locked = deadline !== "unlimited" && (start === null || now >= start);
  const name = (club: string) =>
    event.candidates.find((row) => row.club === club)?.name || club;

  async function save() {
    setSaving(true);
    try {
      const response = await fetch("/api/predictions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          league,
          ranking: selected,
          gameStart: event.gameStart,
        }),
      });
      notify(t(await response.text()), response.ok ? "success" : "error");
      if (response.ok) setSaved(selected);
      else setSelected(saved);
    } catch {
      setSelected(saved);
      notify(t("An unknown error happened"), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Paper elevation={1} sx={{ p: 2, height: "100%" }}>
      {start !== null && (
        <Typography sx={{ mb: 1 }}>
          {t(overall ? "Season starts: {date}" : "Event starts: {date}", {
            date: new Date(start * 1000),
          })}
        </Typography>
      )}
      {!readOnly && locked && (
        <Alert severity="info">{t("Ranking prediction is locked")}</Alert>
      )}
      {event.candidates.length < size && (
        <Alert severity="info">
          {t("Not enough participants for this ranking")}
        </Alert>
      )}
      {Array.from(
        {
          length: Math.min(
            size,
            Math.max(event.candidates.length, selected.length),
          ),
        },
        (_, index) =>
          readOnly || locked ? (
            <Typography key={index}>
              {index + 1}.{" "}
              {selected[index] ? name(selected[index]) : t("No prediction")}
            </Typography>
          ) : (
            <TextField
              key={index}
              select
              fullWidth
              margin="dense"
              label={`${t("Position")} ${index + 1}`}
              value={selected[index] ?? ""}
              disabled={saving || event.candidates.length < size}
              onChange={(e) =>
                setSelected((previous) => {
                  const next = Array.from(
                    { length: size },
                    (_, i) => previous[i] ?? "",
                  );
                  next[index] = e.target.value;
                  return next;
                })
              }
            >
              <MenuItem value="" disabled>
                {t("Select a participant")}
              </MenuItem>
              {event.candidates.map((candidate) => (
                <MenuItem
                  key={candidate.club}
                  value={candidate.club}
                  disabled={selected.some(
                    (pick, i) => i !== index && pick === candidate.club,
                  )}
                >
                  {candidate.name || candidate.club}
                </MenuItem>
              ))}
            </TextField>
          ),
      )}
      {event.candidates.some((candidate) => candidate.teamScore !== null) && (
        <Typography sx={{ mt: 1 }}>
          {t("Current ranking")}:{" "}
          {event.candidates
            .filter((candidate) => candidate.teamScore !== null)
            .sort((a, b) => (b.teamScore ?? 0) - (a.teamScore ?? 0))
            .map(
              (candidate) =>
                `${candidate.name || candidate.club} (${candidate.teamScore})`,
            )
            .join(", ")}
        </Typography>
      )}
      {!readOnly && !locked && (
        <Button
          onClick={() => void save()}
          disabled={
            saving ||
            selected.length !== size ||
            selected.some((pick) => !pick) ||
            new Set(selected).size !== size
          }
        >
          {t("Save")}
        </Button>
      )}
    </Paper>
  );
}

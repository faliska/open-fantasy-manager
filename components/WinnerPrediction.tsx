import { NotifyContext, TranslateContext } from "../Modules/context";
import type { WinnerCandidate } from "#/Modules/predictions";
import { Alert, MenuItem, Paper, TextField, Typography } from "@mui/material";
import { useContext, useEffect, useState } from "react";

export default function WinnerPrediction({
  league,
  candidates,
  pick,
  actualWinners,
  gameStart,
  deadline,
  readOnly,
  overall = false,
}: {
  league: number;
  candidates: WinnerCandidate[];
  pick: string | null;
  actualWinners: string[];
  gameStart: number | null;
  deadline: string;
  readOnly: boolean;
  overall?: boolean;
}) {
  const t = useContext(TranslateContext);
  const notify = useContext(NotifyContext);
  const [selected, setSelected] = useState(pick ?? "");
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 10000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => setSelected(pick ?? ""), [pick]);
  const locked =
    deadline !== "unlimited" && (gameStart === null || now >= gameStart);
  const name = (club: string) =>
    candidates.find((candidate) => candidate.club === club)?.name || club;

  async function save(club: string) {
    setSaving(true);
    notify(t("Saving"));
    try {
      const response = await fetch("/api/predictions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          league,
          club,
          ...(gameStart !== null ? { gameStart } : {}),
        }),
      });
      notify(t(await response.text()), response.ok ? "success" : "error");
      if (response.ok) setSelected(club);
    } catch {
      notify(t("An unknown error happened"), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Paper elevation={1} sx={{ p: 2, height: "100%" }}>
      {gameStart !== null && (
        <Typography sx={{ mb: 1 }}>
          {t(overall ? "Season starts: {date}" : "Event starts: {date}", {
            date: new Date(gameStart * 1000),
          })}
        </Typography>
      )}
      {!readOnly && locked && (
        <Alert severity="info">{t("Winner prediction is locked")}</Alert>
      )}
      {candidates.length === 0 ? (
        <Alert severity="info">{t("No participants available")}</Alert>
      ) : readOnly || locked ? (
        <Typography>
          {t("Winner pick")}: {selected ? name(selected) : t("No prediction")}
        </Typography>
      ) : (
        <TextField
          select
          fullWidth
          label={t("Winner pick")}
          value={selected}
          disabled={saving}
          onChange={(event) => void save(event.target.value)}
        >
          <MenuItem value="" disabled>
            {t("Select a participant")}
          </MenuItem>
          {candidates.map((candidate) => (
            <MenuItem key={candidate.club} value={candidate.club}>
              {candidate.name || candidate.club}
            </MenuItem>
          ))}
        </TextField>
      )}
      {actualWinners.length > 0 && (
        <Typography sx={{ mt: 1 }}>
          {t("Current leaders")}: {actualWinners.map(name).join(", ")}
        </Typography>
      )}
    </Paper>
  );
}

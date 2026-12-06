import { Alert, Box, Button, TextField, Typography } from "@mui/material";
import { useContext, useState } from "react";
import { useRouter } from "next/router";
import { NotifyContext, TranslateContext } from "../Modules/context";
import {
  FormationRules,
  parseFormationRules,
  parseRosterSlots,
  validFormationRules,
} from "../Modules/rosterSlots";
import type { leagueSettings } from "../types/database";

export default function FormationRulesEditor({
  settings,
}: {
  settings: leagueSettings;
}) {
  const t = useContext(TranslateContext);
  const notify = useContext(NotifyContext);
  const router = useRouter();
  const slots = parseRosterSlots(settings.rosterSlots);
  const existing = parseFormationRules(settings.formationRules, slots);
  const [rules, setRules] = useState<FormationRules>(
    () =>
      existing ?? {
        total: 1,
        slots: Object.fromEntries(
          slots.map((slot) => [slot.key, { min: 0, max: 1 }]),
        ),
        defaultFormation: Object.fromEntries(
          slots.map((slot) => [slot.key, 0]),
        ),
      },
  );
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const response = await fetch(
        `/api/league/${settings.leagueID}/formation`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ formationRules: rules }),
        },
      );
      notify(t(await response.text()), response.ok ? "success" : "error");
      if (response.ok) await router.replace(router.asPath);
    } catch {
      notify(t("An unknown error happened"), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box sx={{ my: 2 }}>
      <Typography variant="h6">{t("Formation rules")}</Typography>
      {!settings.formationRules && (
        <Alert severity="info">
          {t(
            "First configuration migrates existing formations and benches excess players.",
          )}
        </Alert>
      )}
      <TextField
        type="number"
        label={t("Lineup total")}
        value={rules.total}
        onChange={(event) =>
          setRules({ ...rules, total: Number(event.target.value) })
        }
      />
      {slots.map((slot) => (
        <Box key={slot.key} sx={{ my: 1 }}>
          <Typography>{t(slot.label)}</Typography>
          <TextField
            type="number"
            size="small"
            label={t("Minimum")}
            value={rules.slots[slot.key]?.min ?? 0}
            onChange={(event) =>
              setRules({
                ...rules,
                slots: {
                  ...rules.slots,
                  [slot.key]: {
                    ...rules.slots[slot.key],
                    min: Number(event.target.value),
                  },
                },
              })
            }
          />
          <TextField
            type="number"
            size="small"
            label={t("Maximum")}
            value={rules.slots[slot.key]?.max ?? 0}
            onChange={(event) =>
              setRules({
                ...rules,
                slots: {
                  ...rules.slots,
                  [slot.key]: {
                    ...rules.slots[slot.key],
                    max: Number(event.target.value),
                  },
                },
              })
            }
          />
          <TextField
            type="number"
            size="small"
            label={t("Default")}
            value={rules.defaultFormation[slot.key] ?? 0}
            onChange={(event) =>
              setRules({
                ...rules,
                defaultFormation: {
                  ...rules.defaultFormation,
                  [slot.key]: Number(event.target.value),
                },
              })
            }
          />
        </Box>
      ))}
      <Button
        variant="outlined"
        disabled={saving || !validFormationRules(rules, slots)}
        onClick={() => void save()}
      >
        {t("Save formation rules")}
      </Button>
    </Box>
  );
}

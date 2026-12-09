import { Alert, Box, Button, Typography } from "@mui/material";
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
import FormationRulesFields, {
  initialFormationRules,
} from "./FormationRulesFields";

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
    () => existing ?? initialFormationRules(slots),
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
      <FormationRulesFields slots={slots} rules={rules} onChange={setRules} />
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

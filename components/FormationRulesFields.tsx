import { Box, TextField, Typography } from "@mui/material";
import { useContext } from "react";
import { TranslateContext } from "../Modules/context";
import type { FormationRules, RosterSlot } from "../Modules/rosterSlots";

export function initialFormationRules(slots: RosterSlot[]): FormationRules {
  return {
    total: 1,
    slots: Object.fromEntries(
      slots.map((slot) => [slot.key, { min: 0, max: 1 }]),
    ),
    defaultFormation: Object.fromEntries(slots.map((slot) => [slot.key, 0])),
  };
}

export default function FormationRulesFields({
  slots,
  rules,
  onChange,
}: {
  slots: RosterSlot[];
  rules: FormationRules;
  onChange: (rules: FormationRules) => void;
}) {
  const t = useContext(TranslateContext);
  return (
    <>
      <TextField
        type="number"
        label={t("Lineup total")}
        value={rules.total}
        onChange={(event) =>
          onChange({ ...rules, total: Number(event.target.value) })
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
              onChange({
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
              onChange({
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
              onChange({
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
    </>
  );
}

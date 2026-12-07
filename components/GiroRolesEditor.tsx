import React, { useState } from "react";
import { Button, MenuItem, TextField, Typography } from "@mui/material";
import type { Rider } from "../store/Giro/official";

const roles = [
  { value: "gc", label: "General classification" },
  { value: "sprinter", label: "Sprinter" },
  { value: "climber", label: "Climber" },
];

export function parseGiroRoles(value: string): Record<string, unknown> | null {
  if (!value.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function GiroRiderRoleList({
  riders,
  assignments,
  onChange,
}: {
  riders: Rider[];
  assignments: Record<string, unknown>;
  onChange: (value: string) => void;
}) {
  const missing = riders.filter(
    (rider) => !roles.some((role) => role.value === assignments[rider.id]),
  ).length;
  return (
    <>
      <Typography>
        {missing} of {riders.length} riders need a role. Assignments are fantasy
        classifications, not official roles.
      </Typography>
      {riders.map((rider) => (
        <TextField
          select
          key={rider.id}
          label={`${rider.name} (${rider.id})`}
          value={
            roles.some((role) => role.value === assignments[rider.id])
              ? assignments[rider.id]
              : ""
          }
          onChange={(event) =>
            onChange(
              JSON.stringify({
                ...assignments,
                [rider.id]: event.target.value,
              }),
            )
          }
        >
          <MenuItem value="">Unassigned</MenuItem>
          {roles.map((role) => (
            <MenuItem key={role.value} value={role.value}>
              {role.label}
            </MenuItem>
          ))}
        </TextField>
      ))}
    </>
  );
}

export default function GiroRolesEditor({
  year,
  value,
  onChange,
}: {
  year: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [loaded, setLoaded] = useState<{ year: string; riders: Rider[] }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const assignments = parseGiroRoles(value);

  async function loadRiders() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/admin/giro-riders?year=${encodeURIComponent(year)}`,
      );
      if (!response.ok) throw new Error(await response.text());
      const riders: Rider[] = await response.json();
      setLoaded({ year, riders });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load riders");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button
        variant="outlined"
        onClick={loadRiders}
        disabled={loading || !/^\d{4}$/.test(year)}
      >
        {loading ? "Loading riders..." : "Load Giro riders"}
      </Button>
      {error && <Typography color="error">{error}</Typography>}
      {assignments === null ? (
        <TextField
          label="Rider roles JSON"
          error
          helperText="Correct the existing JSON before editing roles."
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        loaded?.year === year && (
          <GiroRiderRoleList
            riders={loaded.riders}
            assignments={assignments}
            onChange={onChange}
          />
        )
      )}
      <Typography>Save plugin settings after assigning the roles.</Typography>
    </>
  );
}

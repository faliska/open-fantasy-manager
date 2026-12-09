import Menu from "../../components/Menu";
import redirect from "../../Modules/league";
import Head from "next/head";
import { SquadPlayer as Player } from "../../components/Player";
import { useContext, useState } from "react";
import { leagueSettings } from "#types/database";
import {
  Alert,
  AlertTitle,
  Box,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Switch,
  TextField,
  Button,
  Typography,
} from "@mui/material";
import { getLeagueInfo, LeagueInfo } from "../api/squad/[league]";
import { NotifyContext, TranslateContext } from "../../Modules/context";
import { getServerSession } from "next-auth";
import { authOptions } from "#/pages/api/auth/[...nextauth]";
import { GetServerSideProps } from "next";
import {
  BENCH_POSITION,
  Formation,
  isFootballSlots,
  formationsEqual,
  validFormation,
} from "#Modules/rosterSlots";

interface squadMember {
  playeruid: string;
  starred: boolean;
  status: string;
}
// Buckets a league's players into one array per roster slot key, plus a
// "bench" array, based on the league's configured roster slots instead of a
// hard-coded att/mid/def/gk list.
function groupSquadByPosition(
  players: LeagueInfo["players"],
  slotKeys: string[],
): Record<string, squadMember[]> {
  const grouped: Record<string, squadMember[]> = { [BENCH_POSITION]: [] };
  for (const key of slotKeys) grouped[key] = [];
  players.forEach((e) => {
    if (grouped[e.position] !== undefined) {
      grouped[e.position].push({
        playeruid: e.playeruid,
        starred: e.starred,
        status: e.status,
      });
    }
  });
  return grouped;
}
export default function Home({
  league,
  leagueInfo,
  transferOpen,
  leagueSettings,
}: {
  league: number;
  leagueInfo: LeagueInfo;
  transferOpen: boolean;
  leagueSettings: leagueSettings;
}) {
  const notify = useContext(NotifyContext);
  const t = useContext(TranslateContext);
  const [showSelling, setShowSelling] = useState(true);
  const [rosterSlots, setRosterSlots] = useState(leagueInfo.rosterSlots);
  const slotKeys = rosterSlots.map((slot) => slot.key);
  const [squad, setSquad] = useState<Record<string, squadMember[]>>(() =>
    groupSquadByPosition(leagueInfo.players, slotKeys),
  );
  const [formation, setFormation] = useState(leagueInfo.formation);
  const [draftFormation, setDraftFormation] = useState(leagueInfo.formation);
  const [formationRules, setFormationRules] = useState(
    leagueInfo.formationRules,
  );
  const [savingFormation, setSavingFormation] = useState(false);
  const [position_total, setPosition_total] = useState(
    leagueInfo.position_total,
  );
  const [validFormations, setValidFormations] = useState(
    leagueInfo.validFormations,
  );
  // Checks if the league is archived
  if (leagueSettings.archived) {
    return (
      <>
        <Head>
          <title>
            {t("Squad for {leagueName}", {
              leagueName: leagueSettings.leagueName,
            })}
          </title>
        </Head>
        <Menu league={league} />
        <h1>
          {t("Squad for {leagueName}", {
            leagueName: leagueSettings.leagueName,
          })}
        </h1>
        <Alert severity={"warning"} className="notification">
          <AlertTitle>{t("This league is archived")}</AlertTitle>
          <p>{t("This league is archived and this screen is disabled. ")}</p>
        </Alert>
      </>
    );
  }
  if (!leagueSettings.fantasyEnabled) {
    return (
      <>
        <Head>
          <title>
            {t("Squad for {leagueName}", {
              leagueName: leagueSettings.leagueName,
            })}
          </title>
        </Head>
        <Menu league={league} />
        <h1>
          {t("Squad for {leagueName}", {
            leagueName: leagueSettings.leagueName,
          })}
        </h1>
        <Alert severity={"warning"} className="notification">
          <AlertTitle>{t("Fantasy is Disabled")}</AlertTitle>
          <p>
            {t("Fantasy manager must be enabled in the league to use this. ")}
          </p>
        </Alert>
      </>
    );
  }
  const field: Record<string, boolean> = Object.fromEntries(
    slotKeys.map((key) => [
      key,
      (squad[key]?.length ?? 0) < (formation[key] ?? 0),
    ]),
  );
  function getSquad() {
    fetch(`/api/squad/${league}`).then(async (e) => {
      const val: LeagueInfo = await e.json();
      setRosterSlots(val.rosterSlots);
      setFormation(val.formation);
      setDraftFormation(val.formation);
      setFormationRules(val.formationRules);
      setSquad(
        groupSquadByPosition(
          val.players,
          val.rosterSlots.map((slot) => slot.key),
        ),
      );
      setValidFormations(val.validFormations);
      setPosition_total(val.position_total);
    });
  }
  /**
   * This function checks if the formation can be changed to the new formation.
   *
   * @param {Formation} newFormation - A record of how many players are required in each roster slot.
   * @return {boolean} Returns true if the new formation is invalid (not enough room for the current squad), false otherwise.
   */
  function changeToFormation(newFormation: Formation): boolean {
    return slotKeys.some(
      (key) => (newFormation[key] ?? 0) - (squad[key]?.length ?? 0) < 0,
    );
  }
  const FieldPlayers = (
    <Box sx={{ width: { xs: "100%", lg: "50%" } }}>
      {rosterSlots.map((slot) => (
        <Box key={slot.key}>
          <h2>{t(slot.label)}</h2>
          {(squad[slot.key] ?? []).map((e) => (
            <Player
              uid={e.playeruid}
              key={e.playeruid}
              league={league}
              starred={e.starred}
              update={getSquad}
              status={e.status}
              leagueType={leagueSettings.league}
              field={undefined}
              transferOpen={transferOpen}
              hideButton={!transferOpen && leagueSettings.top11}
            />
          ))}
        </Box>
      ))}
    </Box>
  );
  const BenchPlayers = (
    <Box sx={{ width: { xs: "100%", lg: "50%" } }}>
      <h2>{t("Bench")}</h2>
      <FormControlLabel
        control={
          <Switch
            id="showSelling"
            onChange={(e) => {
              setShowSelling(e.target.checked);
            }}
            checked={showSelling}
          />
        }
        label={
          transferOpen
            ? t("Show Players that are being sold")
            : t("Show Players that are being bought")
        }
      />
      {squad[BENCH_POSITION].filter(
        (e) => showSelling || e.status !== (transferOpen ? "sell" : "buy"),
      ).map(
        (
          e, // Used to get the players for the bench
        ) => (
          <Player
            uid={e.playeruid}
            key={e.playeruid}
            field={field}
            league={league}
            update={getSquad}
            status={e.status}
            leagueType={leagueSettings.league}
            starred={
              !transferOpen && leagueSettings.top11 ? e.starred : undefined
            }
            transferOpen={transferOpen}
            hideButton={!transferOpen && leagueSettings.top11}
          />
        ),
      )}
    </Box>
  );
  return (
    <>
      <Head>
        <title>
          {t("Squad for {leagueName}", {
            leagueName: leagueSettings.leagueName,
          })}
        </title>
      </Head>
      <Menu league={league} />
      <h1>
        {t("Squad for {leagueName}", { leagueName: leagueSettings.leagueName })}
      </h1>
      {formationRules ? (
        <Box>
          <Typography>
            {t("Formation")} ({t("Lineup total")}: {formationRules.total})
          </Typography>
          {rosterSlots.map((slot) => (
            <TextField
              key={slot.key}
              type="number"
              size="small"
              label={t(slot.label)}
              value={draftFormation[slot.key] ?? 0}
              onChange={(event) =>
                setDraftFormation({
                  ...draftFormation,
                  [slot.key]: Number(event.target.value),
                })
              }
              helperText={`${formationRules.slots[slot.key].min} - ${formationRules.slots[slot.key].max}`}
            />
          ))}
          <Button
            disabled={
              savingFormation ||
              !validFormation(draftFormation, formationRules, rosterSlots) ||
              changeToFormation(draftFormation) ||
              (!transferOpen && !!leagueSettings.top11)
            }
            onClick={async () => {
              setSavingFormation(true);
              try {
                const response = await fetch(`/api/squad/${league}`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ formation: draftFormation }),
                });
                notify(
                  t(await response.text()),
                  response.ok ? "success" : "error",
                );
                if (response.ok) getSquad();
              } catch {
                notify(t("An unknown error happened"), "error");
              } finally {
                setSavingFormation(false);
              }
            }}
          >
            {t("Save formation")}
          </Button>
        </Box>
      ) : validFormations.length ? (
        <>
          <InputLabel htmlFor="formation">{t("Formation")}</InputLabel>
          <Select
            onChange={(e) => {
              // Used to change the formation
              const newFormation = JSON.parse(e.target.value);
              notify("Saving");
              fetch(`/api/squad/${league}`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  formation: newFormation,
                }),
              }).then(async (response) => {
                notify(
                  await response.text(),
                  response.ok ? "success" : "error",
                );
                if (response.ok) setFormation(newFormation);
              });
            }}
            value={JSON.stringify(
              validFormations.find((item) =>
                formationsEqual(item, formation),
              ) ?? formation,
            )}
            id="formation"
          >
            {validFormations.map((val) => (
              <MenuItem
                key={JSON.stringify(val)}
                disabled={changeToFormation(val)}
                value={JSON.stringify(val)}
              >
                {val["def"]}-{val["mid"]}-{val["att"]}
              </MenuItem>
            ))}
          </Select>
        </>
      ) : (
        <Alert severity="info">
          {t("A league admin must configure formation rules.")}
        </Alert>
      )}
      {isFootballSlots(rosterSlots) ? (
        <Typography>
          {t(
            "You have {att} attacker(s), {mid} midfielder(s), {def} defender(s), and {gk} goalkeeper(s) in your squad. ",
            {
              att: position_total["att"] ?? 0,
              mid: position_total["mid"] ?? 0,
              def: position_total["def"] ?? 0,
              gk: position_total["gk"] ?? 0,
            },
          )}
        </Typography>
      ) : (
        <Typography>
          {rosterSlots
            .map((slot) => `${t(slot.label)}: ${position_total[slot.key] ?? 0}`)
            .join(", ")}
        </Typography>
      )}
      <Box sx={{ display: { xs: "block", lg: "none" } }}>
        {FieldPlayers}
        {BenchPlayers}
      </Box>
      <Box
        sx={{
          gap: 0.5,
          display: { xs: "none", lg: "flex" },
        }}
      >
        {FieldPlayers}
        {BenchPlayers}
      </Box>
    </>
  );
}

// Gets the users session
export const getServerSideProps: GetServerSideProps = async (ctx) => {
  const session = await getServerSession(ctx.req, ctx.res, authOptions);
  // Gets the league info
  const leagueInfo: LeagueInfo | void = await getLeagueInfo(
    parseInt(String(ctx.query.league)),
    session?.user?.id ? session?.user?.id : -1,
  ).catch((e) => {
    console.error(e);
  });
  return await redirect(ctx, { leagueInfo });
};

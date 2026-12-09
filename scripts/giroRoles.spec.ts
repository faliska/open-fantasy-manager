import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getServerSession } from "next-auth";
import type { NextApiRequest, NextApiResponse } from "next";
import GiroRolesEditor, {
  GiroRiderRoleList,
  parseGiroRoles,
} from "../components/GiroRolesEditor";
import handler from "../pages/api/admin/giro-riders";
import { fetchCalendar, fetchRiders } from "../store/Giro/official";

jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("#/pages/api/auth/[...nextauth]", () => ({ authOptions: {} }), {
  virtual: true,
});
jest.mock("../store/Giro/official", () => ({
  fetchCalendar: jest.fn(),
  fetchRiders: jest.fn(),
}));

const riders = [
  { id: "rider-a", name: "Rider A" },
  { id: "rider-b", name: "Rider B" },
];

afterEach(() => jest.clearAllMocks());

test("renders rider roles and preserves unrelated assignments when editing", () => {
  const onChange = jest.fn();
  const assignments = { "rider-a": "gc", previous: "climber" };
  const markup = renderToStaticMarkup(
    React.createElement(GiroRiderRoleList, { riders, assignments, onChange }),
  );
  expect(markup).toContain("Rider A");
  expect(markup).toContain("Rider B");
  expect(markup).toContain("1 of 2 riders need a role");
  const elements = React.Children.toArray(
    GiroRiderRoleList({ riders, assignments, onChange }).props.children,
  ) as React.ReactElement<{
    label?: string;
    onChange?: (event: unknown) => void;
  }>[];
  elements
    .find((element) => element.props.label === "Rider B (rider-b)")
    ?.props.onChange?.({
      target: { value: "sprinter" },
    });
  expect(JSON.parse(onChange.mock.calls[0][0])).toEqual({
    "rider-a": "gc",
    "rider-b": "sprinter",
    previous: "climber",
  });
});

test("keeps malformed JSON visible for repair instead of replacing it", () => {
  expect(parseGiroRoles("{")).toBeNull();
  const markup = renderToStaticMarkup(
    React.createElement(GiroRolesEditor, {
      year: "2026",
      value: "{",
      onChange: jest.fn(),
    }),
  );
  expect(markup).toContain("Correct the existing JSON");
  expect(markup).toContain('value="{"');
});

function response() {
  return {
    status: jest.fn().mockReturnThis(),
    end: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

test("restricts the rider list to admins and validates the requested edition", async () => {
  const req = {
    method: "GET",
    query: { year: "2026" },
  } as unknown as NextApiRequest;
  const res = response();
  jest.mocked(getServerSession).mockResolvedValueOnce(null);
  await handler(req, res as unknown as NextApiResponse);
  expect(res.status).toHaveBeenLastCalledWith(401);
  jest
    .mocked(getServerSession)
    .mockResolvedValueOnce({ user: { admin: false } } as never);
  await handler(req, res as unknown as NextApiResponse);
  expect(res.status).toHaveBeenLastCalledWith(403);
  jest
    .mocked(getServerSession)
    .mockResolvedValue({ user: { admin: true } } as never);
  await handler(
    { ...req, query: { year: "bad" } },
    res as unknown as NextApiResponse,
  );
  expect(res.status).toHaveBeenLastCalledWith(400);
  expect(fetchRiders).not.toHaveBeenCalled();

  jest
    .mocked(fetchCalendar)
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error("wrong year"));
  jest.mocked(fetchRiders).mockResolvedValueOnce(riders);
  await handler(req, res as unknown as NextApiResponse);
  expect(fetchCalendar).toHaveBeenCalledWith(2026);
  expect(res.status).toHaveBeenLastCalledWith(200);
  expect(res.json).toHaveBeenCalledWith(riders);
  await handler(req, res as unknown as NextApiResponse);
  expect(res.status).toHaveBeenLastCalledWith(502);
  expect(fetchRiders).toHaveBeenCalledTimes(1);
});

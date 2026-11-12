import { tool } from "ai";
import { z } from "zod";
import { httpGet, retrievedAt, round, runTool, ToolUserError } from "@/lib/tools/common";

// Narzędzie „waluty”: kurs średni waluty wobec złotego i przeliczenie kwoty.
// Dane: API NBP, tabela A (api.nbp.pl, bez klucza). Dokumentacja: https://api.nbp.pl
// Zapytanie: GET /api/exchangerates/rates/a/{kod}/?format=json. Nieznany kod: HTTP 404 z tekstem.

const NBP_API = "https://api.nbp.pl/api/exchangerates/rates/a";

const nbpResponse = z.object({
  currency: z.string(),
  code: z.string(),
  rates: z.array(z.object({ effectiveDate: z.string(), mid: z.number().positive() })).min(1),
});

export type Direction = "na_pln" | "z_pln";

export async function getRate(currency: string, amount?: number, direction: Direction = "na_pln") {
  const code = currency.trim().toUpperCase();
  return runTool("NBP", async () => {
    if (!/^[A-Z]{3}$/.test(code)) {
      throw new ToolUserError("Kod waluty to 3 litery, np. EUR, USD, CHF, GBP.");
    }
    if (code === "PLN") {
      throw new ToolUserError("To jest złoty (PLN), a kursy podaję wobec złotego. Podaj inną walutę, np. EUR, USD, CHF.");
    }

    const res = await httpGet(`${NBP_API}/${code.toLowerCase()}/?format=json`);
    if (res.status === 404) {
      throw new ToolUserError(
        `Nie znalazłem waluty ${code} w tabeli A kursów średnich NBP. Podaj kod z tabeli A, np. EUR, USD, GBP, CHF, CZK, NOK, SEK.`,
      );
    }
    if (!res.ok) throw new Error(`NBP: HTTP ${res.status}`);
    const parsed = nbpResponse.parse(res.json);
    const { mid, effectiveDate } = parsed.rates[0];

    const conversion =
      amount === undefined
        ? undefined
        : direction === "na_pln"
          ? { kwota: amount, z: code, na: "PLN", wynik: round(amount * mid, 2) }
          : { kwota: amount, z: "PLN", na: code, wynik: round(amount / mid, 2) };

    return {
      ok: true as const,
      zrodlo: "NBP, tabela A (kurs średni)",
      waluta: code,
      nazwa: parsed.currency,
      kursSredniPLN: mid,
      dataKursu: effectiveDate,
      ...(conversion ? { przeliczenie: conversion } : {}),
      uwaga: "To kurs średni NBP, a nie kurs kupna lub sprzedaży w banku czy kantorze.",
      pobrano: retrievedAt(),
    };
  });
}

export const walutyTool = tool({
  description:
    "Podaje aktualny kurs średni NBP waluty wobec złotego (PLN) i, jeśli podano kwotę, przelicza ją. " +
    "Użyj, gdy użytkownik pyta o kurs euro, dolara, franka itp. albo chce przeliczyć kwotę na złote lub ze złotych na walutę. " +
    "Podaj kod waluty (3 litery, np. EUR). Domyślnie kwota jest w podanej walucie i przeliczana na złote " +
    "(kierunek na_pln); dla kwoty w złotych użyj kierunku z_pln. Gdy wynik ma pole blad, przekaż je użytkownikowi.",
  inputSchema: z.object({
    waluta: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{3}$/, "Kod waluty to 3 litery, np. EUR.")
      .describe("Kod waluty ISO, np. EUR, USD, GBP, CHF, CZK."),
    kwota: z.number().positive().max(1e12).optional().describe("Kwota do przeliczenia (opcjonalnie)."),
    kierunek: z
      .enum(["na_pln", "z_pln"])
      .optional()
      .describe("na_pln: kwota w podanej walucie na złote (domyślnie). z_pln: kwota w złotych na podaną walutę."),
  }),
  execute: async ({ waluta, kwota, kierunek }) => getRate(waluta, kwota, kierunek),
});

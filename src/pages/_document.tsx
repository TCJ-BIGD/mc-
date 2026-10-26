import { ColorModeScript } from "@chakra-ui/react";
import { Head, Html, Main, NextScript } from "next/document";

// ColorModeScript MUST live in <Head> so the color-mode class is applied to
// <html> before React hydrates. Placing it inside the component tree (as it
// previously was, in the config provider) makes the server-rendered <html>
// class differ from the client's first render and triggers a hydration error
// on every page. suppressHydrationWarning silences the benign class diff that
// the script still causes on <html> itself.
export default function Document() {
  return (
    <Html lang="zh-Hans" suppressHydrationWarning>
      <Head>
        <ColorModeScript initialColorMode="light" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}

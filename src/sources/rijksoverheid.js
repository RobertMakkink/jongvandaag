// Nieuws van de Rijksoverheid (rijksoverheid.nl, CC0). Gebruikt de algemene bron voor het Rijksoverheid-platform.
import { rijksSource } from "./rijksplatform.js";

const src = rijksSource({ key: "rijksoverheid", host: "www.rijksoverheid.nl", label: "Rijksoverheid" });
export const { key, label, fetchLatest } = src;

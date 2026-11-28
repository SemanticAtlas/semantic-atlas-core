/** Colour-blind-safe sequential scale (viridis, 9 steps, dark to light). */
export declare const SEQUENTIAL: readonly ["#440154", "#472d7b", "#3b528b", "#2c728e", "#21918c", "#28ae80", "#5ec962", "#addc30", "#fde725"];
export declare const MISSING_COLOUR = "#9a9a9a";
export declare const OTHER_COLOUR = "#c8c8c8";
export interface LegendEntry {
    label: string;
    colour: string;
    count: number;
    /** Indices of the items of this entry. */
    members: number[];
}
export interface CategoricalEncoding {
    colours: string[];
    legend: LegendEntry[];
}
export interface CategoricalOptions {
    /** Categories with their own colour (default 17; the 18th colour is reserved for "other"). */
    max?: number;
    /** Fixed colour of a category (for example a cluster's). */
    colourOf?: (value: string) => string;
    otherLabel?: string;
    missingLabel?: string;
}
export declare function categoricalColours(values: readonly (string | null | undefined)[], options?: CategoricalOptions): CategoricalEncoding;
export interface NumericEncoding {
    colours: string[];
    min: number;
    max: number;
    missing: number;
}
export declare function numericColours(values: readonly number[]): NumericEncoding;
/** Relative sizes in [0, 1] by rank; `null` values (fixed size) and missing values get 0.5. */
export declare function sizes(values: readonly number[] | null, n?: number): number[];
//# sourceMappingURL=encode.d.ts.map
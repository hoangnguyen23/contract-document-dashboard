package vn.documentarchive.extraction;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import vn.documentarchive.document.DocumentController;

/**
 * Reads amounts written in Vietnamese words ("Mười hai tỷ năm trăm triệu đồng"), so an amount the model reports can be
 * checked against the words printed next to the figures, and an amount written only in words can still be found.
 */
public final class VietnameseNumbers {
    /** A run of number words in the text and the amount it says. */
    public record Run(int start, int end, long value) {}

    private static final Map<String, Integer> DIGITS = Map.ofEntries(Map.entry("khong", 0), Map.entry("mot", 1),
            Map.entry("hai", 2), Map.entry("ba", 3), Map.entry("bon", 4), Map.entry("nam", 5), Map.entry("sau", 6),
            Map.entry("bay", 7), Map.entry("tam", 8), Map.entry("chin", 9));
    private static final Map<String, Long> SCALES = Map.of("nghin", 1_000L, "ngan", 1_000L, "trieu", 1_000_000L,
            "ty", 1_000_000_000L, "ti", 1_000_000_000L);
    private static final Set<String> WORDS = Set.of("khong", "mot", "hai", "ba", "bon", "tu", "nam", "lam", "sau", "bay",
            "tam", "chin", "muoi", "tram", "nghin", "ngan", "trieu", "ty", "ti", "linh", "le");
    private static final Pattern WORD = Pattern.compile("[a-z]+");

    private VietnameseNumbers() {}

    /** The amount a phrase of number words says, or null when it is not one ("đồng" and "chẵn" are allowed at the end). */
    public static Long parse(String words) {
        if (words == null) return null;
        var tokens = new ArrayList<String>();
        Matcher m = WORD.matcher(DocumentController.fold(words));
        while (m.find()) tokens.add(m.group());
        while (!tokens.isEmpty() && List.of("dong", "chan", "vnd").contains(tokens.getLast())) tokens.removeLast();
        if (tokens.isEmpty() || !tokens.stream().allMatch(WORDS::contains)) return null;
        return value(tokens);
    }

    /** Every phrase of at least two number words with a "mươi", "trăm" or scale word in it, e.g. "ba tỷ đồng". */
    public static List<Run> runs(String folded) {
        var out = new ArrayList<Run>();
        Matcher m = WORD.matcher(folded);
        var tokens = new ArrayList<String>();
        int start = -1, end = -1, lastEnd = -1;
        while (m.find()) {
            boolean joined = lastEnd >= 0 && folded.substring(lastEnd, m.start()).matches("[\\s,]*");
            if (!joined || !WORDS.contains(m.group())) {
                add(out, tokens, start, end);
                tokens.clear();
                start = -1;
            }
            if (WORDS.contains(m.group())) {
                if (start < 0) start = m.start();
                tokens.add(m.group());
                end = m.end();
            }
            lastEnd = m.end();
        }
        add(out, tokens, start, end);
        return out;
    }

    private static void add(List<Run> out, List<String> tokens, int start, int end) {
        if (tokens.size() < 2 || tokens.stream().noneMatch(t -> SCALES.containsKey(t) || t.equals("muoi") || t.equals("tram"))) return;
        Long value = value(tokens);
        if (value != null && value > 0) out.add(new Run(start, end, value));
    }

    private static Long value(List<String> tokens) {
        long total = 0, chunk = 0, lastScale = 0;
        int pending = -1;
        String previous = "";
        for (String t : tokens) {
            boolean afterTens = previous.equals("muoi"), afterZero = previous.equals("linh") || previous.equals("le");
            Integer digit = DIGITS.get(t);
            if (t.equals("tu") && (afterTens || afterZero)) digit = 4;
            if (t.equals("lam") && afterTens) digit = 5;
            if (digit != null) {
                if (afterTens || afterZero) chunk += digit;
                else if (pending >= 0) return null; // "hai ba" is not a number
                else pending = digit;
            } else if (t.equals("muoi")) {
                chunk += (pending >= 0 ? pending : 1) * 10L;
                pending = -1;
            } else if (t.equals("tram")) {
                chunk += (pending >= 0 ? pending : 1) * 100L;
                pending = -1;
            } else if (SCALES.containsKey(t)) {
                long scale = SCALES.get(t);
                long part = chunk + Math.max(pending, 0);
                if (part == 0 && total == 0) part = 1;
                // "một nghìn tỷ": a larger scale multiplies everything before it.
                total = total > 0 && scale > lastScale ? (total + part) * scale : total + part * scale;
                lastScale = scale;
                chunk = 0;
                pending = -1;
            } else if (!t.equals("linh") && !t.equals("le")) {
                return null;
            }
            previous = t;
        }
        return total + chunk + Math.max(pending, 0);
    }
}

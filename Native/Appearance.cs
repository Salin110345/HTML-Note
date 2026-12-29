using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows.Forms;

namespace HtmlNotes
{
    internal static class AppearanceSettings
    {
        private static string FilePath { get { return Path.Combine(Ui.ProfileRoot, "appearance.json"); } }

        internal static Dictionary<string, object> Load()
        {
            try
            {
                using (var file = new FileStream(FilePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var reader = new StreamReader(file, Encoding.UTF8))
                    return Normalize(NoteFiles.Json.DeserializeObject(reader.ReadToEnd()) as Dictionary<string, object>);
            }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
        }

        internal static Dictionary<string, object> Save(Dictionary<string, object> appearance)
        {
            var settings = Normalize(appearance);
            if (settings == null)
                throw new ArgumentException("界面设置需要 12 至 24 的字体大小和有效的颜色值。");

            var path = FilePath;
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var content = Encoding.UTF8.GetBytes(NoteFiles.Json.Serialize(settings));
            var exists = File.Exists(path);
            try { NoteFiles.WriteFile(path, content, exists); }
            catch (IOException)
            {
                if (exists || !File.Exists(path)) throw;
                NoteFiles.WriteFile(path, content, true);
            }
            return settings;
        }

        private static Dictionary<string, object> Normalize(Dictionary<string, object> appearance)
        {
            var rawSize = NoteFiles.Get(appearance, "fontSize");
            var colors = NormalizeColors(NoteFiles.Get(appearance, "colors"));
            if (!(rawSize is int) || (int)rawSize < 12 || (int)rawSize > 24 || colors == null)
                return null;

            var themeIds = new HashSet<string>(new[] { "light", "dark", "warm", "navy-coral" }, StringComparer.Ordinal);
            var customThemes = new List<Dictionary<string, object>>();
            var savedThemes = NoteFiles.Get(appearance, "customThemes") as IList;
            if (savedThemes != null)
            {
                foreach (var entry in savedThemes)
                {
                    var theme = entry as Dictionary<string, object>;
                    var id = NoteFiles.Str(theme, "id");
                    var name = NoteFiles.Str(theme, "name");
                    var scheme = NormalizeColors(NoteFiles.Get(theme, "colors"));
                    if (String.IsNullOrEmpty(id) || !id.StartsWith("custom-", StringComparison.Ordinal) ||
                        String.IsNullOrWhiteSpace(name) || scheme == null || !themeIds.Add(id)) continue;
                    var saved = NoteFiles.Obj("id", id, "name", name.Trim(), "colors", scheme);
                    var motion = NoteFiles.Get(theme, "motion") as Dictionary<string, object>;
                    if (motion != null) saved["motion"] = NormalizeMotion(motion);
                    customThemes.Add(saved);
                }
            }
            var active = NoteFiles.Str(appearance, "activeTheme");
            var next = NoteFiles.Get(appearance, "nextThemeNumber");
            var textSize = NoteFiles.Get(appearance, "defaultTextFontSize");
            var scaleStep = NoteFiles.Get(appearance, "objectScaleStep");
            return NoteFiles.Obj("fontSize", rawSize, "colors", colors,
                "defaultTextFontSize", textSize is int && (int)textSize >= 6 && (int)textSize <= 256 ? (int)textSize : 16,
                "reading", NormalizeReading(NoteFiles.Get(appearance, "reading") as Dictionary<string,object>),
                "objectScaleStep", scaleStep is int && (int)scaleStep >= 1 && (int)scaleStep <= 100 ? (int)scaleStep : 10,
                "activeTheme", themeIds.Contains(active) ? active : "light", "customThemes", customThemes,
                "nextThemeNumber", next is int && (int)next >= 1 ? (int)next : customThemes.Count + 1,
                "canvasBackground", NormalizeCanvasBackground(NoteFiles.Get(appearance, "canvasBackground") as Dictionary<string, object>),
                "motion", NormalizeMotion(NoteFiles.Get(appearance, "motion") as Dictionary<string, object>));
        }

        private static Dictionary<string, object> NormalizeReading(Dictionary<string, object> value)
        {
            if (value == null) return NoteFiles.Obj();
            var preset = NoteFiles.Get(value,"preset") as string;
            var result = NoteFiles.Obj("preset",preset=="quality" || preset=="speed" ? preset : "balanced",
                "fps",NoteFiles.Get(value,"fps") as bool? ?? false);
            foreach(var name in new[]{"titlePercent","imageLimit","detail","sheet","delay"})
            {
                var number = NoteFiles.Get(value,name);
                if(number is int && (int)number >= 0 && (int)number <= 4096) result[name]=number;
            }
            return result;
        }

        private static Dictionary<string, object> NormalizeMotion(Dictionary<string, object> motion)
        {
            var result = NoteFiles.Obj();
            foreach (var key in new[] { "inertia", "trails", "ruler", "confetti" })
                result[key] = NoteFiles.Get(motion, key) as bool? ?? true;
            foreach (var key in new[] { "strength", "rebound", "trailStrength", "confettiStrength" })
            {
                var number = NoteFiles.Get(motion, key);
                result[key] = number is int && (int)number >= 0 && (int)number <= 100 ? (int)number : 50;
            }
            return result;
        }

        private static Dictionary<string, object> NormalizeCanvasBackground(Dictionary<string, object> background)
        {
            var mode = NoteFiles.Str(background, "mode");
            var firstFactor = ReadBackgroundNumber(background, "firstFactor", 2, 5, 1);
            var secondFactor = ReadBackgroundNumber(background, "secondFactor", 3, 20, 1);
            var firstThreshold = ReadBackgroundNumber(background, "firstThreshold", 0.1, 8);
            var secondThreshold = ReadBackgroundNumber(background, "secondThreshold", 0.1, 4);
            bool grid = (NoteFiles.Get(background,"snapToGrid") as bool?) ?? false;
            bool dots = (NoteFiles.Get(background,"snapToDots") as bool?) ?? false;
            if (NoteFiles.Get(background,"snapToComponents")==null && grid && dots) grid = dots = false;
            return NoteFiles.Obj("mode", mode == "plain" || mode == "grid" || mode == "dots" ? mode : "both",
                "gridLineWidth", ReadBackgroundNumber(background, "gridLineWidth", 0.5, 1),
                "gridSpacing", ReadBackgroundNumber(background, "gridSpacing", 5, 20, 5),
                "dotDiameter", ReadBackgroundNumber(background, "dotDiameter", 1, 3),
                "dotSpacing", ReadBackgroundNumber(background, "dotSpacing", 5, 20, 5),
                "autoMerge", (NoteFiles.Get(background, "autoMerge") as bool?) ?? true,
                "firstFactor", firstFactor < secondFactor ? firstFactor : 5,
                "secondFactor", firstFactor < secondFactor ? secondFactor : 20,
                "firstThreshold", firstThreshold > secondThreshold ? firstThreshold : 8,
                "secondThreshold", firstThreshold > secondThreshold ? secondThreshold : 4,
                "snapToDisplayed", (NoteFiles.Get(background, "snapToDisplayed") as bool?) ?? true,
                "snapToGrid", grid, "snapToDots", dots,
                "snapToGuides", (NoteFiles.Get(background,"snapToGuides") as bool?) ?? true,
                "snapToComponents", (NoteFiles.Get(background,"snapToComponents") as bool?) ?? true,
                "snapRange", Math.Min(50, ReadBackgroundNumber(background,"snapRange",1,6)),
                "snapStroke", Math.Min(8, ReadBackgroundNumber(background,"snapStroke",.5,1)));
        }

        private static double ReadBackgroundNumber(Dictionary<string, object> background, string key, double min, double fallback, int step = 0)
        {
            var raw = NoteFiles.Get(background, key);
            if (!(raw is int || raw is long || raw is decimal || raw is double)) return fallback;
            var number = Convert.ToDouble(raw, CultureInfo.InvariantCulture);
            if (Double.IsNaN(number) || Double.IsInfinity(number) || number < min) return fallback;
            if (step > 0 && (number > 9007199254740991 || number % step != 0)) return fallback;
            return number;
        }

        private static Dictionary<string, object> NormalizeColors(object input)
        {
            var colors = input as Dictionary<string, object>;
            if (colors == null) return null;
            var clean = new Dictionary<string, object>();
            foreach (var entry in colors)
            {
                string value = entry.Value as string;
                if (!IsColor(value)) return null;
                clean[entry.Key] = value.ToUpperInvariant();
            }
            return clean;
        }

        private static bool IsColor(string value)
        {
            uint rgb;
            return value != null && value.Length == 7 && value[0] == '#' &&
                uint.TryParse(value.Substring(1), NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out rgb);
        }

        internal static int FontSize(Dictionary<string, object> appearance)
        {
            var value = NoteFiles.Get(appearance, "fontSize");
            return value is int ? (int)value : 14;
        }

        // A missing profile returns null to the web editor so locally saved
        // preferences can still load. Mirror its first-run colors for native UI.
        // A saved light profile deliberately stores an empty color map.
        private static readonly Dictionary<string, object> FirstRunColors = new Dictionary<string, object> {
            { "topbar-background", "#0E2B53" }, { "body-text", "#0E2B53" },
            { "toolbar-background", "#FFFFFF" }, { "selected-background", "#FFE6C9" },
            { "selected-text", "#0E2B53" }, { "icon-color", "#2D4D73" },
            { "button-background", "#FFFFFF" }, { "button-text", "#15375E" },
            { "button-border", "#CBD7E6" }, { "muted-text", "#506580" },
            { "input-background", "#FFFFFF" }, { "input-text", "#0E2B53" },
            { "hover-background", "#FFF1E5" }, { "hover-text", "#0E2B53" },
            { "pressed-background", "#FDD7A6" }, { "pressed-text", "#0E2B53" },
            { "focus-color", "#B63B35" }
        };

        internal static Color ThemeColor(Dictionary<string, object> appearance, string key, string fallback)
        {
            var colors = appearance == null ? FirstRunColors :
                NoteFiles.Get(appearance, "colors") as Dictionary<string, object>;
            var value = NoteFiles.Get(colors, key) as string;
            return ColorTranslator.FromHtml(value ?? fallback);
        }
    }

    internal sealed class PageToolbarButton : Button
    {
        private readonly bool icon;
        private Color normalBackground;
        private Color normalText;
        private Color hoverBackground;
        private Color hoverText;
        private Color pressedBackground;
        private Color pressedText;
        private Color border;
        private Color focus;
        private Color disabledText;
        private bool hovered;
        private bool pressed;

        internal PageToolbarButton(bool icon)
        {
            this.icon = icon;
            ApplyAppearance(null);
        }

        internal void ApplyAppearance(Dictionary<string, object> appearance)
        {
            normalBackground = AppearanceSettings.ThemeColor(appearance, "button-background", "#FFFFFF");
            normalText = icon ? AppearanceSettings.ThemeColor(appearance, "icon-color", "#4C6660") :
                AppearanceSettings.ThemeColor(appearance, "button-text", "#233530");
            hoverBackground = AppearanceSettings.ThemeColor(appearance, "hover-background", "#E7F1EE");
            hoverText = AppearanceSettings.ThemeColor(appearance, "hover-text", "#184E43");
            pressedBackground = AppearanceSettings.ThemeColor(appearance, "pressed-background", "#CBE4DA");
            pressedText = AppearanceSettings.ThemeColor(appearance, "pressed-text", "#143F36");
            border = AppearanceSettings.ThemeColor(appearance, "button-border", "#D9E4DF");
            focus = AppearanceSettings.ThemeColor(appearance, "focus-color", "#237364");
            disabledText = AppearanceSettings.ThemeColor(appearance, "muted-text", "#4D5E62");
            BackColor = normalBackground;
            ForeColor = normalText;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs args)
        {
            Color background = normalBackground;
            Color foreground = normalText;
            if (!Enabled) foreground = disabledText;
            else if (pressed && (hovered || Focused))
            {
                background = pressedBackground;
                foreground = pressedText;
            }
            else if (hovered)
            {
                background = hoverBackground;
                foreground = hoverText;
            }
            args.Graphics.Clear(background);
            using (var pen = new Pen(Focused && ShowFocusCues ? focus : border))
                args.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
            TextRenderer.DrawText(args.Graphics, Text, Font, ClientRectangle, foreground, TextFormatFlags.HorizontalCenter |
                TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
        }

        protected override void OnMouseEnter(EventArgs args) { base.OnMouseEnter(args); hovered = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs args) { base.OnMouseLeave(args); hovered = false; Invalidate(); }

        protected override void OnMouseDown(MouseEventArgs args)
        {
            base.OnMouseDown(args);
            if (args.Button == MouseButtons.Left) { pressed = true; Invalidate(); }
        }

        protected override void OnMouseUp(MouseEventArgs args)
        {
            base.OnMouseUp(args);
            if (args.Button == MouseButtons.Left) { pressed = false; Invalidate(); }
        }

        protected override void OnMouseCaptureChanged(EventArgs args)
        {
            base.OnMouseCaptureChanged(args);
            if (!Capture) { pressed = false; Invalidate(); }
        }

        protected override void OnKeyDown(KeyEventArgs args)
        {
            base.OnKeyDown(args);
            if (args.KeyCode == Keys.Space) { pressed = true; Invalidate(); }
        }

        protected override void OnKeyUp(KeyEventArgs args)
        {
            base.OnKeyUp(args);
            if (args.KeyCode == Keys.Space) { pressed = false; Invalidate(); }
        }

        protected override void OnLostFocus(EventArgs args)
        {
            base.OnLostFocus(args);
            pressed = false;
            Invalidate();
        }
    }
}

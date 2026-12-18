using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;

internal static partial class NoteFiles
{
    private static readonly string[] EndpointNames = { "start", "end" };

    internal static Dictionary<string, object> RecycleLayer(string currentPath, Dictionary<string, object> args,
        string expectedRevision, string projectRoot)
    {
        var note = ValidateNote(Get(args, "note"));
        var pages = Children(note, "pages").ToList();
        var pageId = Str(args, "pageId");
        var requestedLayer = Get(args, "layerId");
        if (requestedLayer != null && !(requestedLayer is string))
            throw new InvalidOperationException("请选择要移入回收站的图层。");
        var layerId = requestedLayer as string;
        var page = pages.FirstOrDefault(item => Str(item, "id") == pageId && !String.IsNullOrEmpty(pageId));
        if (page == null) throw new InvalidOperationException("请选择要移入回收站的图层组。");
        var layers = Children(page, "layers").ToList();
        var layer = layerId == null ? null : layers.FirstOrDefault(item => Str(item, "id") == layerId);
        if (layerId != null && layer == null) throw new InvalidOperationException("所选图层已不存在。");

        var recycledLayers = layer == null ? layers : new List<Dictionary<string, object>> { layer };
        if (IsLocked(page) || recycledLayers.Any(HasLockedLayer))
            throw new InvalidOperationException("请先解锁要移入回收站的图层组或图层。");

        var removedIds = new HashSet<string>(recycledLayers.SelectMany(ObjectsInLayerTree)
            .Select(item => Str(item, "id")).Where(id => !String.IsNullOrEmpty(id)), StringComparer.Ordinal);
        var retainedPages = layer == null ? pages.Where(item => item != page) : pages;
        var retainedLayers = retainedPages.SelectMany(item => Children(item, "layers").Where(child => child != layer)
            .Select(child => new { Page = item, Layer = child })).ToList();
        foreach (var retained in retainedLayers)
        {
            if (HasLockedReference(retained.Layer, IsLocked(retained.Page), removedIds))
                throw new InvalidOperationException("移入回收站会改变锁定图层中的连线。请先解锁对应图层。");
        }

        var positions = Get(args, "resolvedEndpoints") as Dictionary<string, object>;
        // Build the export from a deep copy. Never prune the original timeline
        // or its links when splitting off a single layer.
        var exportPage = Json.Deserialize<Dictionary<string, object>>(Json.Serialize(page));
        var skipped = layer == null ? new List<string>() : SelectExportLayers(exportPage, new[] { layerId }, positions);
        var template = new Dictionary<string, object>(note);
        template["pages"] = new[] { exportPage };
        template["activePageId"] = pageId;
        var removedAssets = AssetAttachments(template).ToList();
        var stem = SafeName(currentPath == null ? Str(args, "draftName") : Path.GetFileNameWithoutExtension(currentPath),
                "未命名笔记") + "-HTML-" + SafeName(Str(page, "name"), "图层组");
        if (layer != null) stem += "-" + SafeName(Str(layer, "name"), "图层");
        var project = projectRoot ?? RootFor(currentPath);
        var exportedPath = ExportRecycledNote(currentPath, RecycleDirectory(), stem, project, template, removedIds, positions);

        foreach (var retained in retainedLayers)
            foreach (var item in ObjectsInLayerTree(retained.Layer))
                DetachEndpoints(item, positions, removedIds.Contains);
        RemoveRecycledContent(note, pages, page, layers, layer);

        Dictionary<string, object> current;
        try
        {
            current = currentPath == null ? Wrap(null, note, project, null) : Save(currentPath, note, expectedRevision, removedAssets);
        }
        catch (Exception error)
        {
            throw new IOException("副本已导出到：" + exportedPath + Environment.NewLine + "原笔记写回失败：" + error.Message, error);
        }
        return Obj("exportedPath", exportedPath, "document", current, "saved", currentPath != null,
            "skippedTimelines", skipped);
    }

    private static void RemoveRecycledContent(Dictionary<string, object> note, List<Dictionary<string, object>> pages,
        Dictionary<string, object> page, List<Dictionary<string, object>> layers, Dictionary<string, object> layer)
    {
        if (layer == null)
        {
            var index = pages.IndexOf(page);
            pages.RemoveAt(index);
            if (pages.Count == 0)
            {
                var emptyLayer = NewEmptyLayer();
                pages.Add(Obj("id", Guid.NewGuid().ToString(), "name", "第 1 页", "expanded", true,
                    "activeLayerId", Str(emptyLayer, "id"), "layers", new[] { emptyLayer },
                    "viewport", Obj("x", 0, "y", 0, "zoom", 1)));
            }
            note["pages"] = pages;
            if (Str(note, "activePageId") == Str(page, "id") || pages.Count == 1)
                note["activePageId"] = Str(pages[Math.Min(index, pages.Count - 1)], "id");
            return;
        }

        var layerIndex = layers.IndexOf(layer);
        layers.RemoveAt(layerIndex);
        if (layers.Count == 0) layers.Add(NewEmptyLayer());
        page["layers"] = layers;
        if (Str(page, "activeLayerId") == Str(layer, "id") || layers.Count == 1)
            page["activeLayerId"] = Str(layers[Math.Min(layerIndex, layers.Count - 1)], "id");
    }

    private static Dictionary<string, object> NewEmptyLayer()
    {
        return Obj("id", Guid.NewGuid().ToString(), "name", "图层 1", "objects", new object[0]);
    }

    private static string ExportRecycledNote(string source, string directory, string name, string project,
        Dictionary<string, object> template, HashSet<string> ids, Dictionary<string, object> positions)
    {
        for (var number = 1; number < Int32.MaxValue; number++)
        {
            var suffix = (number == 1 ? "" : " (" + number.ToString(CultureInfo.InvariantCulture) + ")") + ".html";
            var stem = name;
            if (stem.Length + suffix.Length > 255)
                stem = SubstringWithoutSplitSurrogate(stem, 255 - suffix.Length);
            var destination = Path.Combine(directory, stem + suffix);
            if (File.Exists(destination) || Directory.Exists(destination)) continue;

            var copy = Json.Deserialize<Dictionary<string, object>>(Json.Serialize(template));
            foreach (var item in AssetObjects(copy))
                DetachEndpoints(item, positions, id => !ids.Contains(id));
            try
            {
                ExportCopy(source, destination, copy, project);
                return destination;
            }
            catch (IOException error)
            {
                var code = error.HResult & 0xffff;
                if ((code != 80 && code != 183) || !File.Exists(destination)) throw;
            }
        }
        throw new IOException("无法为回收文件确定可用的名称。");
    }

    private static IEnumerable<Dictionary<string, object>> NestedLayers(Dictionary<string, object> layer)
    {
        foreach (var item in Children(layer, "objects"))
        {
            var container = Child(item, "container");
            if (container == null) continue;
            foreach (var nested in Children(container, "layers")) yield return nested;
        }
    }

    private static IEnumerable<Dictionary<string, object>> ObjectsInLayerTree(Dictionary<string, object> layer)
    {
        return Children(layer, "objects").Concat(NestedLayers(layer).SelectMany(ObjectsInLayerTree));
    }

    private static bool HasLockedLayer(Dictionary<string, object> layer)
    {
        return IsLocked(layer) || NestedLayers(layer).Any(HasLockedLayer);
    }

    private static bool HasLockedReference(Dictionary<string, object> layer, bool inherited, HashSet<string> removedIds)
    {
        var locked = inherited || IsLocked(layer);
        return (locked && Children(layer, "objects").Any(item => References(item, removedIds))) ||
            NestedLayers(layer).Any(child => HasLockedReference(child, locked, removedIds));
    }

    private static bool IsLocked(Dictionary<string, object> item)
    {
        var locked = Get(item, "locked");
        return locked is bool && (bool)locked;
    }

    private static Dictionary<string, object> Child(Dictionary<string, object> item, string key)
    {
        return Get(item, key) as Dictionary<string, object>;
    }

    private static bool References(Dictionary<string, object> item, HashSet<string> objectIds)
    {
        return EndpointNames.Any(end => objectIds.Contains(Str(Child(item, end), "objectId")));
    }

    private static void DetachEndpoints(Dictionary<string, object> item, Dictionary<string, object> positions,
        Func<string, bool> shouldDetach)
    {
        var id = Str(item, "id");
        var resolved = !String.IsNullOrEmpty(id) ? Child(positions, id) : null;
        foreach (var end in EndpointNames)
        {
            var endpoint = Child(item, end);
            var linkedId = Str(endpoint, "objectId");
            if (String.IsNullOrEmpty(linkedId) || !shouldDetach(linkedId)) continue;
            var coordinates = Child(resolved, end);
            item[end] = Obj("x", Get(coordinates, "x") ?? Get(endpoint, "x"), "y", Get(coordinates, "y") ?? Get(endpoint, "y"));
        }
    }

    private static string SafeName(string value, string fallback)
    {
        var invalid = Path.GetInvalidFileNameChars();
        var safe = new string((value ?? "").Select(character => invalid.Contains(character) ? '_' : character).ToArray())
            .Trim().TrimEnd('.', ' ');
        return safe.Length == 0 ? fallback : safe;
    }

    private static string SubstringWithoutSplitSurrogate(string text, int length)
    {
        if (Char.IsHighSurrogate(text[length - 1])) length--;
        return text.Substring(0, length);
    }

}

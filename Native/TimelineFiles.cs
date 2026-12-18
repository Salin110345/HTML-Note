using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using Data = System.Collections.Generic.Dictionary<string, object>;

internal static partial class NoteFiles
{
    // Include collapsed containers and locked/hidden layers. Scope is a data
    // dependency, independent of the current viewport and playback state.
    private static IEnumerable<Data> ExportLayerTree(Data layer)
    {
        yield return layer;
        foreach (var child in NestedLayers(layer).SelectMany(ExportLayerTree)) yield return child;
    }

    private static IEnumerable<string> TimelineKeys(Data node, string field)
    {
        var map = Child(node, field);
        if (map != null)
            foreach (var key in map.Keys) yield return key;
        var list = Get(node, field) as IList;
        if (list == null) yield break;
        foreach (var item in list)
        {
            string key = item as string ?? Str(item as Data, "objectId") ?? Str(item as Data, "id");
            if (!String.IsNullOrEmpty(key)) yield return key;
        }
    }

    // The caller supplies a disposable model, never the live document. This is
    // also used to preview an export before touching the destination directory.
    private static List<string> SelectExportLayers(Data page, IList requested, Data positions)
    {
        var notices = new List<string>();
        var ids = new HashSet<string>(requested.OfType<string>(), StringComparer.Ordinal);
        var roots = Children(page, "layers").ToList();
        var chosen = roots.Where(l => ids.Contains(Str(l, "id"))).ToList();
        if (ids.Count == 0 || chosen.Count != ids.Count || requested.Count != ids.Count)
            throw new InvalidOperationException("所选图层已变化，请重新选择要另存的图层。");
        if (chosen.Count == roots.Count) return notices;

        var layers = new Dictionary<string, string>(StringComparer.Ordinal);
        var owners = new Dictionary<string, string>(StringComparer.Ordinal);
        var selected = new HashSet<string>(StringComparer.Ordinal);
        foreach (var root in roots)
        {
            var included = chosen.Contains(root);
            foreach (var layer in ExportLayerTree(root))
            {
                var id = Str(layer, "id");
                if (String.IsNullOrEmpty(id)) continue;
                layers[id] = layer == root ? Str(root, "name") ?? id
                    : (Str(root, "name") ?? Str(root, "id")) + " / " + (Str(layer, "name") ?? id);
                if (included) selected.Add(id);
                foreach (var item in Children(layer, "objects"))
                {
                    var key = Str(item, "id");
                    if (!String.IsNullOrEmpty(key)) owners[key] = id;
                }
            }
        }

        var retained = new List<Data>();
        foreach (var timeline in Children(page, "timelines"))
        {
            var nodes = Children(timeline, "nodes").Concat(new[] { Child(timeline, "initial") }).ToList();
            var dependencies = new HashSet<string>(nodes.SelectMany(n => TimelineKeys(n, "layers")), StringComparer.Ordinal);
            var missing = new HashSet<string>(StringComparer.Ordinal);
            foreach (var objectId in nodes.SelectMany(n => TimelineKeys(n, "objects").Concat(TimelineKeys(n, "links"))))
            {
                string owner;
                if (owners.TryGetValue(objectId, out owner)) dependencies.Add(owner);
                else missing.Add("已缺失的组件 " + objectId);
            }
            var original = Str(timeline, "layerId");
            if (dependencies.Count == 0 && !String.IsNullOrEmpty(original)) dependencies.Add(original);
            foreach (var dep in dependencies.Where(id => !selected.Contains(id)))
            {
                string name;
                missing.Add(layers.TryGetValue(dep, out name) ? name : dep);
            }
            if (missing.Count > 0)
            {
                notices.Add("「" + (Str(timeline, "name") ?? "时间轴") + "」缺少 " + String.Join("、", missing));
                continue;
            }
            if (!selected.Contains(original))
            {
                // Prefer an included root over a hidden or locked container layer.
                var root = chosen.FirstOrDefault(l => dependencies.Contains(Str(l, "id")));
                timeline["layerId"] = Str(root, "id") ?? dependencies.FirstOrDefault() ?? Str(chosen[0], "id");
            }
            retained.Add(timeline);
        }
        page["layers"] = chosen;
        if (!ids.Contains(Str(page, "activeLayerId"))) page["activeLayerId"] = Str(chosen[0], "id");
        if (page.ContainsKey("timelines")) page["timelines"] = retained;
        FilterTimelineViews(page, new HashSet<string>(retained.Select(t => Str(t, "id"))));
        var objects = chosen.SelectMany(ObjectsInLayerTree).ToList();
        var present = new HashSet<string>(objects.Select(o => Str(o, "id")), StringComparer.Ordinal);
        foreach (var item in objects)
            DetachEndpoints(item, positions, id => !present.Contains(id));
        return notices;
    }

    private static HashSet<string> FilterTimelineViews(Data page, HashSet<string> keep)
    {
        var removed = new HashSet<string>(StringComparer.Ordinal);
        foreach (var layer in Children(page, "layers").SelectMany(ExportLayerTree))
        {
            var items = Children(layer, "objects").ToList();
            if (items.RemoveAll(o => {
                if (Str(o, "type") != "timelineView" || (keep != null && keep.Contains(Str(o, "timelineId")))) return false;
                removed.Add(Str(o, "id"));
                return true;
            }) > 0) layer["objects"] = items;
        }
        return removed;
    }

    // A linked preview / copied attachment never becomes a second timeline
    // editor. Opening the source itself still loads its complete document.
    internal static void ExcludeEmbeddedTimelines(Data note)
    {
        foreach (var page in Children(note, "pages"))
        {
            page.Remove("timelines");
            var removed = FilterTimelineViews(page, null);
            if (removed.Count > 0)
                foreach (var item in ObjectsInLayers(page)) DetachEndpoints(item, null, removed.Contains);
        }
    }
}

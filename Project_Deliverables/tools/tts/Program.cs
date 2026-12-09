// Generates one WAV per narration line with an installed Windows voice and writes durations.json.
// Usage: dotnet run -- <narration.json> <outDir> [voiceNameContains=Zira] [rate=1.08]
using System.Text.Json;
using Windows.Media.SpeechSynthesis;
using Windows.Storage.Streams;

var input = args.ElementAtOrDefault(0) ?? throw new ArgumentException("narration.json path required");
var outDir = args.ElementAtOrDefault(1) ?? "narration";
var voiceName = args.ElementAtOrDefault(2) ?? "Zira";
var rate = double.Parse(args.ElementAtOrDefault(3) ?? "1.08", System.Globalization.CultureInfo.InvariantCulture);
Directory.CreateDirectory(outDir);

var voice = SpeechSynthesizer.AllVoices.FirstOrDefault(v => v.DisplayName.Contains(voiceName, StringComparison.OrdinalIgnoreCase) && v.Language.StartsWith("en"))
    ?? SpeechSynthesizer.DefaultVoice;
Console.WriteLine($"voice: {voice.DisplayName} ({voice.Language}); available: {string.Join(", ", SpeechSynthesizer.AllVoices.Select(v => v.DisplayName))}");

using var synth = new SpeechSynthesizer { Voice = voice };
synth.Options.SpeakingRate = rate;
synth.Options.AppendedSilence = SpeechAppendedSilence.Min;
synth.Options.PunctuationSilence = SpeechPunctuationSilence.Min;

var lines = JsonDocument.Parse(File.ReadAllText(input)).RootElement.EnumerateArray()
    .Select(e => (Id: e.GetProperty("id").GetString()!, Speech: e.GetProperty("speech").GetString()!)).ToList();
var durations = new Dictionary<string, double>();
foreach (var (id, speech) in lines)
{
    using SpeechSynthesisStream stream = await synth.SynthesizeTextToStreamAsync(speech);
    var bytes = new byte[stream.Size];
    using (var reader = new DataReader(stream.GetInputStreamAt(0)))
    {
        await reader.LoadAsync((uint)stream.Size);
        reader.ReadBytes(bytes);
    }
    var path = Path.Combine(outDir, id + ".wav");
    await File.WriteAllBytesAsync(path, bytes);
    var byteRate = BitConverter.ToInt32(bytes, 28);           // WAV header: bytes per second
    var dataSize = bytes.Length - 44;                          // PCM data after the 44-byte header
    durations[id] = Math.Round(dataSize / (double)byteRate, 3);
    Console.WriteLine($"{id,-7} {durations[id],6:0.00}s  {speech}");
}
File.WriteAllText(Path.Combine(outDir, "durations.json"), JsonSerializer.Serialize(durations, new JsonSerializerOptions { WriteIndented = true }));
Console.WriteLine($"total speech: {durations.Values.Sum():0.0}s");

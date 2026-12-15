/** Links in a description or comment: web addresses open in a new tab, times like 3:22 seek the player. */
export function LinkedText({ text, onSeek }: { text: string; onSeek: (seconds: number) => void }) {
	return (
		<>
			{text.split(/(https?:\/\/[^\s]+|\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b)/g).map((part, i) => {
				if (i % 2 === 0) return part;
				if (part.startsWith("http")) {
					return <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="font-medium text-white underline decoration-zinc-500 underline-offset-2 hover:decoration-white">{part}</a>;
				}
				const seconds = part.split(":").reduce((total, n) => total * 60 + Number(n), 0);
				return <button key={i} type="button" onClick={() => onSeek(seconds)} className="font-medium text-white underline decoration-zinc-500 underline-offset-2 hover:decoration-white">{part}</button>;
			})}
		</>
	);
}

import { App, FuzzyMatch, FuzzySuggestModal, getIconIds, setIcon } from "obsidian";

/** Searchable list of Obsidian's icons, plus "No icon". */
export class IconPickerModal extends FuzzySuggestModal<string> {
	constructor(
		app: App,
		private readonly onSelect: (iconId: string) => void,
	) {
		super(app);
		this.setPlaceholder("Search icons…");
	}

	override getItems(): string[] {
		return ["(none)", ...getIconIds()];
	}

	override getItemText(item: string): string {
		return item === "(none)" ? "No icon" : item;
	}

	override renderSuggestion(
		item: FuzzyMatch<string>,
		el: HTMLElement,
	): void {
		el.addClass("mr-icon-suggestion");
		if (item.item === "(none)") {
			el.createSpan({ text: "No icon", cls: "mr-icon-suggestion-label" });
			return;
		}
		const preview = el.createSpan({ cls: "mr-icon-suggestion-preview" });
		setIcon(preview, item.item);
		el.createSpan({ text: item.item, cls: "mr-icon-suggestion-label" });
	}

	override onChooseItem(
		item: string,
		_evt: MouseEvent | KeyboardEvent,
	): void {
		this.onSelect(item === "(none)" ? "" : item);
	}
}

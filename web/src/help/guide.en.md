# Markdown guide

Markdown lets you write documents with simple text symbols. Each example shows the source and its rendered result.

## Headings

Source: `# Heading`<br>
Result:

# Heading

Use `#` through `######` for heading levels 1 to 6.

## Bold, italic, and strikethrough

Source: `**bold**`, `*italic*`, `~~strikethrough~~`<br>
Result: **bold**, *italic*, ~~strikethrough~~

## Lists

Unordered list, source `- Apples` and `- Pears`:

- Apples
- Pears

Numbered list, source `1. First step` and `2. Next step`:

1. First step
2. Next step

Task list, source `- [x] Done` and `- [ ] Next`:

- [x] Done
- [ ] Next

## Links

Source: `[Home page](https://example.com)`<br>
Result: [Home page](https://example.com)

## Images

Source: `![Image description](https://example.com/image.png)`<br>
Result:

![Image description](https://example.com/image.png)

Replace the example address with an image URL or a path relative to your document.

## Inline code and code blocks

Source: `` `console.log()` ``<br>
Result: `console.log()`

Use three backticks for a code block. Source:

````text
```js
console.log('Hello!');
```
````

Result:

```js
console.log('Hello!');
```

## Quotes

Source: `> A helpful thought to remember.`<br>
Result:

> A helpful thought to remember.

## Tables

Source:

```text
| Name | Color |
| --- | --- |
| Apple | Red |
```

Result:

| Name | Color |
| --- | --- |
| Apple | Red |

## Horizontal rules

Source: `---` on its own line.<br>
Result:

---

## Math (KaTeX)

Source: `$a^2 + b^2 = c^2$`<br>
Result: $a^2 + b^2 = c^2$

Use `$$ ... $$` for a centered display equation:

$$E = mc^2$$
